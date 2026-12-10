import type { Actor } from "./auth";
import { db, inOrder, withTimeout } from "./db";
import { timezone } from "./env";
import { checkHealth } from "./health";
import { MAKADO_RULE, makadoBriefingBlock } from "./makado";
import { ENTRY_COLUMNS as COLUMNS, type EntryRow, listAreas, privateAreas, savedBy, serializeEntry, shortId } from "./entries";

// Preferences are Roger's rules: the cap is high on purpose so none is silently left out.
const LIMITS = { handoffs: 30, changes: 50, preferences: 200, statuses: 40, waiting: 20, areas: 40, body: 700, recent: 15 };
const FIRST_CHECK_DAYS = 14;
/**
 * The read receipt is per surface, not per session: when several Claude Code sessions run at once, the first one to
 * check in marks everything seen for the others. So the briefing also lists, as title lines, what others saved in the
 * hours just before the last check, labelled as possibly seen already.
 */
const RECENT_WINDOW_HOURS = 12;

export type ChangeEvent = "new" | "updated" | "completed";

export interface Briefing {
  reader: string;
  assistant: string;
  surface: string;
  generated_at: string;
  last_check_at: string | null;
  first_check: boolean;
  peek: boolean;
  /** "compact" (default) shows settled items as a title line; "full" shows every body. */
  detail: "compact" | "full";
  /** How to read a compact briefing. Empty for a full one. */
  note: string;
  timezone: string;
  counts: {
    handoffs_for_you: number;
    changes_since_last_check: number;
    changes_not_shown: number;
    preferences: number;
    preferences_not_shown: number;
  };
  handoffs_for_you: Array<ReturnType<typeof brief> & { new_since_last_check: boolean }>;
  changes_since_last_check: Array<ReturnType<typeof brief> & { event: ChangeEvent }>;
  /** Saved by others in the hours before the last check: another session on this surface may have seen them, this one may not have. Title lines. */
  recent_possibly_seen: Array<ReturnType<typeof brief>>;
  project_status: Array<ReturnType<typeof brief>>;
  preferences: Array<ReturnType<typeof brief>>;
  waiting_on_others: Array<ReturnType<typeof brief>>;
  known_areas: Array<{ area: string; entries: number; last_activity: string }>;
  reminder: string;
  /** Live "coming up" from Makado when MAKADO_IN_BRIEFING=1, else null. Never stored. */
  makado_upcoming: string | null;
  makado_rule: string;
  /** Areas left out of this briefing (church work by default). Read them by searching with the area named. */
  private_areas: string[];
  /** Open handoffs for this assistant that sit in a private area, so they are never silently lost. Count only. */
  private_open_handoffs: number;
  /** Problems Cerebro found with itself (missed backups, rate limits reached). Empty when healthy. */
  health_warnings: string[];
}

function clip(s: string, n = LIMITS.body): { text: string; truncated: boolean } {
  if (s.length <= n) return { text: s, truncated: false };
  return { text: s.slice(0, n).replace(/\s+\S*$/, "") + " …", truncated: true };
}

/** A handoff is urgent when it carries the tag "urgent" or its title starts with URGENT. */
export function isUrgent(e: { kind: string; title: string; tags: string[] }): boolean {
  return e.kind === "handoff" && (e.tags.includes("urgent") || /^\s*urgent\b/i.test(e.title));
}

/** line = title only: the body stays in Cerebro and body_truncated says there is one to fetch. */
function brief(e: EntryRow, mode: "body" | "line" = "body") {
  const full = serializeEntry(e);
  const { text, truncated } = mode === "line" ? { text: "", truncated: e.body.trim().length > 0 } : clip(e.body);
  return {
    id: full.short_id,
    kind: full.kind,
    area: full.area,
    title: full.title,
    body: text,
    body_truncated: truncated,
    assignee: full.assignee,
    handoff_state: full.handoff_state,
    saved_by: full.saved_by,
    created_at: full.created_at,
    updated_at: full.updated_at,
    completed_by: full.completed_by,
    completion_note: full.completion_note,
    stale_since: full.stale_since,
    urgent: isUrgent(e),
  };
}

export const COMPACT_NOTE =
  "Compact briefing. Shown in full: Roger's general preferences, urgent handoffs, handoffs that are new to you, and everything saved since your last check. " +
  "Shown as a title line only: preferences for one area, older open handoffs, project status and items waiting on others. Nothing has been removed from Cerebro. " +
  "Every preference title is a rule you must follow. Before you do any work in an area, read that area's preferences in full: search kind \"preference\" with the area. " +
  "Before you work on a project or act on a handoff, read it first: get the entry by its ID, or search its area. " +
  "For every body at once, ask for the briefing with full set to true.";

export const SAVE_REMINDER =
  "Save as you go without being asked: decisions, status changes, durable facts, Roger's preferences, and handoffs " +
  "for the other assistant or Roger. Mark handoffs done when you finish them. Never save passwords, keys, or card, bank or ID numbers.";

export async function buildBriefing(
  actor: Actor,
  opts: { peek?: boolean; full?: boolean; signal?: AbortSignal } = {},
): Promise<Briefing> {
  const sql = db();
  const [[{ now }], [receipt]] = await inOrder([
    sql<Array<{ now: Date }>>`select now() as now`,
    sql<Array<{ last_checked_at: Date }>>`select last_checked_at from relay.receipts where reader = ${actor.reader}`,
  ]);
  const firstCheck = !receipt;
  const since = receipt?.last_checked_at ?? new Date(now.getTime() - FIRST_CHECK_DAYS * 86400_000);
  const recentFrom = new Date(since.getTime() - RECENT_WINDOW_HOURS * 3600_000);
  const me = actor.assistant;
  const settled: "body" | "line" = opts.full ? "body" : "line";
  // Private areas (church work) never appear here; the empty list matches everything, so the queries stay the same shape.
  const hidden = privateAreas();

  // Makado is a network call with its own short limit: start it now so it runs while the database queries do.
  const makadoPromise = makadoBriefingBlock(new Intl.DateTimeFormat("en-CA", { timeZone: timezone() }).format(now)).catch(() => null);

  const [handoffs, changes, recent, statuses, prefs, waiting, areas, [privateOpen]] = await inOrder([
    sql.unsafe<EntryRow[]>(
      `select ${COLUMNS} from relay.entries
        where kind = 'handoff' and handoff_state = 'open' and archived_at is null and assignee in ($1, 'any')
          and area <> all($2::text[])
        order by created_at asc limit ${LIMITS.handoffs + 1}`,
      [me, hidden] as never[],
    ),
    sql.unsafe<EntryRow[]>(
      `select ${COLUMNS}, count(*) over () as total from relay.entries
        where archived_at is null and updated_at > $1 and last_actor <> $2
          and not (kind = 'handoff' and handoff_state = 'open' and assignee in ($3, 'any'))
          and area <> all($4::text[])
        order by updated_at desc limit ${LIMITS.changes}`,
      [since, actor.reader, me, hidden] as never[],
    ),
    firstCheck
      ? Promise.resolve([] as EntryRow[])
      : sql.unsafe<EntryRow[]>(
          `select ${COLUMNS} from relay.entries
            where archived_at is null and updated_at > $1 and updated_at <= $2 and last_actor <> $3
              and not (kind = 'handoff' and handoff_state = 'open' and assignee in ($4, 'any'))
              and area <> all($5::text[])
            order by updated_at desc limit ${LIMITS.recent}`,
          [recentFrom, since, actor.reader, me, hidden] as never[],
        ),
    sql.unsafe<EntryRow[]>(
      `select * from (
         select distinct on (area) ${COLUMNS} from relay.entries
          where kind = 'status' and archived_at is null and area <> all($1::text[]) order by area, created_at desc
       ) s order by created_at desc limit ${LIMITS.statuses}`,
      [hidden] as never[],
    ),
    sql.unsafe<EntryRow[]>(
      `select ${COLUMNS}, count(*) over () as total from relay.entries where kind = 'preference' and archived_at is null
          and area <> all($1::text[])
        order by area = 'general' desc, area, created_at desc limit ${LIMITS.preferences}`,
      [hidden] as never[],
    ),
    sql.unsafe<EntryRow[]>(
      `select ${COLUMNS} from relay.entries
        where kind = 'handoff' and handoff_state = 'open' and archived_at is null and assignee not in ($1, 'any')
          and (author = $1 or assignee = 'roger') and area <> all($2::text[])
        order by created_at asc limit ${LIMITS.waiting}`,
      [me, hidden] as never[],
    ),
    listAreas(LIMITS.areas, hidden),
    hidden.length
      ? sql.unsafe<Array<{ n: number }>>(
          `select count(*)::int as n from relay.entries
            where kind = 'handoff' and handoff_state = 'open' and archived_at is null and assignee in ($1, 'any')
              and area = any($2::text[])`,
          [me, hidden] as never[],
        )
      : Promise.resolve([{ n: 0 }]),
  ]);

  // After the briefing's own queries, never alongside them: parallel queries can stall on the transaction pooler.
  const healthWarnings = await checkHealth().then((h) => h.warnings, () => [] as string[]);
  const total = Number((changes[0] as unknown as { total?: string | number })?.total ?? 0);
  const prefTotal = Number((prefs[0] as unknown as { total?: string | number })?.total ?? 0);
  const makadoUpcoming = await makadoPromise;

  // Mark things seen last, and only if the caller is still waiting: a briefing nobody received shouldn't hide news.
  // greatest() keeps a slower, older briefing from moving the receipt backwards past a newer one.
  if (!opts.peek && !opts.signal?.aborted) {
    // If the receipt can't be written, still return the briefing: the worst case is seeing these items again next time.
    await withTimeout(
      sql`
      insert into relay.receipts (reader, assistant, surface, last_checked_at)
      values (${actor.reader}, ${actor.assistant}, ${actor.surface}, ${now})
      on conflict (reader) do update set
        previous_checked_at = relay.receipts.last_checked_at,
        last_checked_at = greatest(relay.receipts.last_checked_at, excluded.last_checked_at),
        check_count = relay.receipts.check_count + 1`,
      10000,
    ).catch((err) => console.error("Cerebro: briefing receipt not saved", err));
  }

  const event = (e: EntryRow): ChangeEvent => {
    if (e.created_at > since) return "new";
    if (e.completed_at && e.completed_at > since) return "completed";
    return "updated";
  };

  return {
    reader: actor.reader,
    assistant: actor.assistant,
    surface: actor.surface,
    generated_at: now.toISOString(),
    last_check_at: receipt ? receipt.last_checked_at.toISOString() : null,
    first_check: firstCheck,
    peek: !!opts.peek,
    detail: opts.full ? "full" : "compact",
    note: opts.full ? "" : COMPACT_NOTE,
    timezone: timezone(),
    counts: {
      handoffs_for_you: Math.min(handoffs.length, LIMITS.handoffs),
      changes_since_last_check: total,
      changes_not_shown: Math.max(0, total - changes.length),
      preferences: prefTotal,
      preferences_not_shown: Math.max(0, prefTotal - prefs.length),
    },
    handoffs_for_you: handoffs.slice(0, LIMITS.handoffs).map((e) => {
      const isNew = e.created_at > since && e.last_actor !== actor.reader;
      return { ...brief(e, isNew || isUrgent(e) ? "body" : settled), new_since_last_check: isNew };
    }),
    changes_since_last_check: changes.map((e) => ({ ...brief(e), event: event(e) })),
    recent_possibly_seen: recent.map((e) => brief(e, settled)),
    project_status: statuses.map((e) => brief(e, settled)),
    // General rules apply to every task, so they keep their body. A rule for one area is a title line.
    preferences: prefs.map((e) => brief(e, e.area === "general" ? "body" : settled)),
    waiting_on_others: waiting.map((e) => brief(e, settled)),
    known_areas: areas.map((a) => ({ area: a.area, entries: a.entries, last_activity: new Date(a.last_activity).toISOString() })),
    reminder: SAVE_REMINDER,
    makado_upcoming: makadoUpcoming,
    makado_rule: MAKADO_RULE,
    private_areas: hidden,
    private_open_handoffs: privateOpen?.n ?? 0,
    health_warnings: healthWarnings,
  };
}

/* ---------- Plain text version (for the Claude Code hook and MCP) ---------- */

export function formatWhen(iso: string | Date | null, tz = timezone()): string {
  if (!iso) return "never";
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(d);
}

const ASSISTANT_NAME: Record<string, string> = { claude: "Claude", chatgpt: "GPT", roger: "Roger", any: "anyone" };

export function readerName(reader: string | null): string {
  if (!reader) return "someone";
  const [a, surface] = reader.split(":");
  if (a === "roger") return "Roger";
  if (a === "system") return "Cerebro upkeep";
  return `${ASSISTANT_NAME[a] ?? a} (${surface})`;
}

export function renderBriefingText(b: Briefing, opts: { toolHint?: "mcp" | "rest" } = {}): string {
  const tz = b.timezone;
  const when = (s: string | null) => formatWhen(s, tz);
  const lines: string[] = [];
  const who = `${ASSISTANT_NAME[b.assistant] ?? b.assistant} (${b.surface})`;
  lines.push(`# Cerebro intelligence briefing for ${who}`);
  const peekNote = b.peek ? " (peek: nothing marked as seen)" : "";
  lines.push(
    b.first_check
      ? `First check in, so this covers the last ${FIRST_CHECK_DAYS} days. Generated ${when(b.generated_at)}.${peekNote}`
      : `Last check ${when(b.last_check_at)}. Generated ${when(b.generated_at)}.${peekNote}`,
  );

  if (b.note) lines.push("", b.note);

  if (b.health_warnings?.length) {
    lines.push("", "## Cerebro health: tell Roger");
    for (const w of b.health_warnings) lines.push(`- ${w}`);
  }

  const item = (e: ReturnType<typeof brief>, prefix = "", noByline = false) => {
    const stale = e.stale_since ? ". STALE: no activity in 2+ weeks" : "";
    // Title line only: the body is still in Cerebro, one lookup away.
    if (!e.body && e.body_truncated) {
      return `- [${e.id}] ${prefix}${e.area} · ${e.title}` + (noByline ? "" : ` (${e.saved_by}, ${when(e.created_at)}${stale})`);
    }
    const parts = [`- [${e.id}] ${prefix}${e.area} · ${e.title}`];
    if (!noByline) parts.push(`  Saved by ${e.saved_by}, ${when(e.created_at)}${stale}`);
    if (e.body) parts.push("  " + e.body.replace(/\n+/g, "\n  ") + (e.body_truncated ? ` [more: relay_get ${e.id}]` : ""));
    return parts.join("\n");
  };

  const urgent = b.handoffs_for_you.filter((h) => h.urgent);
  if (urgent.length) {
    lines.push(
      "",
      `## URGENT: do these first (${urgent.length})`,
      "Handle these before any other work in this session, including the task you were opened for. If one asks to stop, cancel or hold a post, check what is already scheduled on every platform now. Tell Roger in your first reply what you did.",
    );
    for (const h of urgent) lines.push(item(h, `${h.new_since_last_check ? "NEW " : ""}`));
  }

  lines.push("", `## Handoffs for you (${b.handoffs_for_you.length})`);
  if (!b.handoffs_for_you.length) lines.push("None open.");
  for (const h of b.handoffs_for_you) {
    if (h.urgent) {
      lines.push(`- [${h.id}] URGENT, see above · ${h.area} · ${h.title}`);
      continue;
    }
    lines.push(item(h, `${h.new_since_last_check ? "NEW " : ""}${h.assignee === "any" ? "for anyone · " : ""}`));
  }

  lines.push("", `## New since your last check (${b.counts.changes_since_last_check})`);
  if (!b.changes_since_last_check.length) lines.push("Nothing new from the other assistant or Roger.");
  for (const c of b.changes_since_last_check) {
    let prefix = c.kind.toUpperCase() + " · ";
    if (c.kind === "handoff") {
      prefix =
        c.handoff_state === "done"
          ? `HANDOFF DONE (was for ${ASSISTANT_NAME[c.assignee ?? ""] ?? c.assignee}) · `
          : `HANDOFF for ${ASSISTANT_NAME[c.assignee ?? ""] ?? c.assignee} · `;
    } else if (c.event === "updated") prefix += "updated · ";
    let s = item(c, prefix);
    if (c.handoff_state === "done" && (c.completed_by || c.completion_note)) {
      s += `\n  Done by ${readerName(c.completed_by)}${c.completion_note ? `: ${c.completion_note}` : ""}`;
    }
    lines.push(s);
  }
  if (b.counts.changes_not_shown > 0) {
    lines.push(`…and ${b.counts.changes_not_shown} more. Use relay_search to look through them.`);
  }

  if (b.recent_possibly_seen.length) {
    lines.push(
      "",
      `## Earlier, possibly already seen (${b.recent_possibly_seen.length})`,
      `Saved by others in the ${RECENT_WINDOW_HOURS} hours before your last check. Another session may have seen these, this one may not have. Open any that matter with relay_get.`,
    );
    for (const r of b.recent_possibly_seen) {
      const prefix = r.kind === "handoff" && r.handoff_state === "done" ? "HANDOFF DONE · " : r.kind.toUpperCase() + " · ";
      lines.push(item(r, prefix));
    }
  }

  lines.push("", "## Project status");
  if (!b.project_status.length) lines.push("No status saved yet.");
  for (const s of b.project_status) lines.push(item(s));

  lines.push("", `## Roger's standing preferences (${b.counts.preferences})`);
  if (!b.preferences.length) lines.push("None saved yet.");
  // A rule needs no byline: leaving it off saves a line per preference in the compact briefing.
  for (const p of b.preferences) lines.push(item(p, "", b.detail === "compact"));
  if (b.counts.preferences_not_shown > 0) {
    lines.push(`…and ${b.counts.preferences_not_shown} more preferences not shown. Search kind "preference" to read them before you rely on this list.`);
  }

  if (b.waiting_on_others.length) {
    lines.push("", "## Waiting on others");
    for (const w of b.waiting_on_others) lines.push(item(w, `for ${ASSISTANT_NAME[w.assignee ?? ""] ?? w.assignee} · `));
  }

  if (b.makado_upcoming) lines.push("", "## Makado: coming up (live)", b.makado_upcoming);

  lines.push("", "## Known areas (reuse these names)");
  lines.push(b.known_areas.length ? b.known_areas.map((a) => `${a.area} (${a.entries})`).join(", ") : "None yet.");
  if (b.private_areas?.length) {
    const open = b.private_open_handoffs
      ? ` ${b.private_open_handoffs} open handoff${b.private_open_handoffs === 1 ? " is" : "s are"} waiting there for you.`
      : "";
    lines.push(
      `Private, left out of this briefing and of searches that don't name them: ${b.private_areas.join(", ")}.${open} ` +
        "Keep that work separate from business work; to work on it, search with the area set to it.",
    );
  }

  lines.push("", "---", b.makado_rule);
  if (opts.toolHint === "rest") {
    lines.push(
      b.reminder,
      "Claude: use the Cerebro MCP tools (relay_save, relay_complete_handoff, relay_search, relay_get, and makado_search, makado_project, makado_upcoming for Makado). IDs can be shortened to 8 characters.",
    );
  } else {
    lines.push(b.reminder, "Tools: relay_save, relay_complete_handoff, relay_search, relay_get, relay_archive; Makado (read only): makado_search, makado_project, makado_note, makado_projects, makado_upcoming. IDs can be shortened to 8 characters.");
  }
  return lines.join("\n");
}

export { savedBy, shortId };
