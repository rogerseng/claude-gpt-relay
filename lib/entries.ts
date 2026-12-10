import { z } from "zod";
import type { Actor } from "./auth";
import { db, readQuery, writeQuery } from "./db";
import { env } from "./env";
import { RelayError } from "./errors";
import { guardWrite } from "./limits";
import { findSecret } from "./safety";

export const KINDS = ["decision", "fact", "preference", "status", "handoff", "note"] as const;
export const ASSIGNEES = ["claude", "chatgpt", "roger", "any"] as const;
export const AUTHORS = ["claude", "chatgpt", "roger", "system"] as const;
export type Kind = (typeof KINDS)[number];
export type Assignee = (typeof ASSIGNEES)[number];

export interface EntryRow {
  id: string;
  kind: Kind;
  area: string;
  title: string;
  body: string;
  tags: string[];
  assignee: Assignee | null;
  handoff_state: "open" | "done" | null;
  completed_at: Date | null;
  completed_by: string | null;
  completion_note: string | null;
  stale_since: Date | null;
  author: string;
  surface: string;
  last_actor: string;
  supersedes: string | null;
  seed_key: string | null;
  archived_at: Date | null;
  archived_by: string | null;
  archive_reason: string | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = `id, kind, area, title, body, tags, assignee, handoff_state, completed_at, completed_by,
  completion_note, stale_since, author, surface, last_actor, supersedes, seed_key, archived_at,
  archived_by, archive_reason, created_at, updated_at`;

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function savedBy(e: Pick<EntryRow, "author" | "surface">): string {
  if (e.author === "roger") return "Roger";
  if (e.author === "system") return "Cerebro upkeep";
  if (e.author === "chatgpt" && e.surface === "jarvis") return "GPT";
  const name = e.author === "claude" ? "Claude" : "GPT";
  return `${name} (${e.surface})`;
}

export function serializeEntry(e: EntryRow) {
  const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
  return {
    id: e.id,
    short_id: shortId(e.id),
    kind: e.kind,
    area: e.area,
    title: e.title,
    body: e.body,
    tags: e.tags,
    assignee: e.assignee,
    handoff_state: e.handoff_state,
    saved_by: savedBy(e),
    author: e.author,
    surface: e.surface,
    created_at: iso(e.created_at),
    updated_at: iso(e.updated_at),
    completed_at: iso(e.completed_at),
    completed_by: e.completed_by,
    completion_note: e.completion_note,
    stale_since: iso(e.stale_since),
    supersedes: e.supersedes,
    archived_at: iso(e.archived_at),
    archive_reason: e.archive_reason,
  };
}
export type SerializedEntry = ReturnType<typeof serializeEntry>;

/** "Brand Deals!" -> "brand-deals" */
export function normalizeArea(raw: string | null | undefined): string {
  const s = (raw ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return s || "general";
}

/**
 * Private areas (Roger's church work by default) stay out of briefings, the Mac widget and default search. They are
 * still stored, exported and backed up, and anyone can read them by naming the area in a search or getting an entry
 * by ID. Set RELAY_PRIVATE_AREAS (or CEREBRO_PRIVATE_AREAS) to a comma-separated list to change it, or "none".
 */
export const DEFAULT_PRIVATE_AREAS = ["ward-clerk"];

export function privateAreas(raw: string | undefined = env("RELAY_PRIVATE_AREAS")): string[] {
  if (raw === undefined) return [...DEFAULT_PRIVATE_AREAS];
  if (/^\s*none\s*$/i.test(raw)) return [];
  const out = new Set<string>();
  for (const part of raw.split(",")) {
    if (!part.trim()) continue;
    const a = normalizeArea(part);
    if (a !== "general") out.add(a); // "general" holds Roger's main rules and can never be private
  }
  return [...out];
}

export function isPrivateArea(area: string | null | undefined, list = privateAreas()): boolean {
  return !!area && list.includes(normalizeArea(area));
}

function normalizeTags(tags: string[] | undefined): string[] {
  const out = new Set<string>();
  for (const t of tags ?? []) {
    const n = normalizeArea(t);
    if (n && n !== "general") out.add(n.slice(0, 32));
  }
  return [...out].slice(0, 12);
}

/* ---------- Input schemas (shared by MCP and REST) ---------- */

export const saveInput = z.object({
  kind: z.enum(KINDS),
  area: z.string().max(80).optional(),
  title: z.string().trim().min(1).max(200),
  body: z.string().max(20000).optional(),
  assignee: z.enum(ASSIGNEES).optional(),
  tags: z.array(z.string().max(40)).max(12).optional(),
  supersedes: z.string().max(36).optional(),
});
export type SaveInput = z.infer<typeof saveInput>;

export const searchInput = z.object({
  query: z.string().max(300).optional(),
  kind: z.enum(KINDS).optional(),
  area: z.string().max(80).optional(),
  author: z.enum(AUTHORS).optional(),
  assignee: z.enum(ASSIGNEES).optional(),
  open_handoffs_only: z.boolean().optional(),
  include_archived: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type SearchInput = z.infer<typeof searchInput>;

/* ---------- ID lookup ---------- */

export async function resolveEntry(idOrPrefix: string): Promise<EntryRow> {
  const raw = (idOrPrefix ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!/^[0-9a-f-]{8,36}$/.test(raw)) {
    throw new RelayError(400, "bad_id", `"${idOrPrefix}" is not a Cerebro ID. Use the full ID or its first 8 characters.`);
  }
  const sql = db();
  const rows = await readQuery(() =>
    raw.length === 36
      ? sql.unsafe<EntryRow[]>(`select ${COLUMNS} from relay.entries where id = $1`, [raw])
      : sql.unsafe<EntryRow[]>(`select ${COLUMNS} from relay.entries where id::text like $1 order by created_at limit 2`, [raw + "%"]),
  );
  if (rows.length === 0) throw new RelayError(404, "not_found", `No Cerebro entry with ID ${idOrPrefix}.`);
  if (rows.length > 1) throw new RelayError(409, "ambiguous_id", `More than one entry starts with ${idOrPrefix}. Use more characters.`);
  return rows[0];
}

/* ---------- Writes ---------- */

export interface SaveResult {
  entry: EntryRow;
  duplicate: boolean;
  superseded: EntryRow | null;
}

export async function saveEntry(actor: Actor, input: SaveInput, opts: { seedKey?: string } = {}): Promise<SaveResult> {
  await guardWrite(actor);
  const area = normalizeArea(input.area);
  const title = input.title.trim();
  const body = (input.body ?? "").trim();
  const tags = normalizeTags(input.tags);

  const secret = findSecret(`${title}\n${body}`);
  if (secret) {
    throw new RelayError(
      422,
      "looks_sensitive",
      `This looks like it contains ${secret}. Cerebro never stores passwords, keys, or card, bank or government ID numbers. ` +
        `Save it without that detail (for example "stored in the password manager").`,
    );
  }

  let assignee: Assignee | null = null;
  if (input.kind === "handoff") {
    assignee = input.assignee ?? "any";
  } else if (input.assignee) {
    throw new RelayError(400, "assignee_not_allowed", "Only handoffs take an assignee. Use kind \"handoff\" to give someone work.");
  }

  const sql = db();
  let supersededRow: EntryRow | null = null;
  if (input.supersedes) supersededRow = await resolveEntry(input.supersedes);

  // Already saved? Return that entry instead of saving it twice. A plain save also ignores capitals and spacing.
  // A save that replaces an entry (supersedes) must match exactly: it may be a correction of just capitals or
  // line breaks, like a version number or a markdown list, and that correction has to be saved.
  if (!opts.seedKey) {
    const loose = !supersededRow;
    const dupes = await readQuery(() =>
      sql.unsafe<EntryRow[]>(
        `select ${COLUMNS} from relay.entries
          where archived_at is null and kind = $1 and area = $2
            and ${loose ? "lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g')) = $3" : "title = $3"}
            and ${loose ? "lower(regexp_replace(btrim(body), '[[:space:]]+', ' ', 'g')) = $4" : "body = $4"}
            and assignee is not distinct from $5 and (kind <> 'handoff' or handoff_state = 'open')
          order by created_at limit 1`,
        [input.kind, area, loose ? sameText(title) : title, loose ? sameText(body) : body, assignee],
      ),
    );
    if (dupes.length) {
      // The save still asked to replace an older entry: do that, or the old one stays active next to its replacement.
      let superseded: EntryRow | null = null;
      if (supersededRow && !supersededRow.archived_at && supersededRow.id !== dupes[0].id) {
        superseded = await archiveRow(actor, supersededRow.id, `Replaced by ${shortId(dupes[0].id)}`);
      }
      return { entry: dupes[0], duplicate: true, superseded };
    }
  }

  const result = await writeQuery(sql.begin(async (tx) => {
    const inserted = await tx.unsafe<EntryRow[]>(
      `insert into relay.entries (kind, area, title, body, tags, assignee, handoff_state, author, surface, last_actor, supersedes, seed_key)
       values ($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, $10, $11, $12)
       ${
         opts.seedKey
           ? `on conflict (seed_key) do update set kind = excluded.kind, area = excluded.area, title = excluded.title,
                body = excluded.body, tags = excluded.tags, assignee = excluded.assignee,
                handoff_state = coalesce(relay.entries.handoff_state, excluded.handoff_state),
                updated_at = case when (relay.entries.title, relay.entries.body, relay.entries.area, relay.entries.kind)
                  is distinct from (excluded.title, excluded.body, excluded.area, excluded.kind) then now() else relay.entries.updated_at end`
           : ""
       }
       returning ${COLUMNS}`,
      [
        input.kind,
        area,
        title,
        body,
        tags,
        assignee,
        input.kind === "handoff" ? "open" : null,
        actor.assistant,
        actor.surface,
        actor.reader,
        supersededRow?.id ?? null,
        opts.seedKey ?? null,
      ],
    );
    const entry = inserted[0];
    let superseded: EntryRow | null = null;
    if (supersededRow && !supersededRow.archived_at) {
      const rows = await tx.unsafe<EntryRow[]>(
        `update relay.entries set archived_at = now(), archived_by = $2, archive_reason = $3, updated_at = now(), last_actor = $2
          where id = $1 and archived_at is null returning ${COLUMNS}`,
        [supersededRow.id, actor.reader, `Replaced by ${shortId(entry.id)}`],
      );
      superseded = rows[0] ?? null;
    }
    return { entry, superseded };
  }));

  return { entry: result.entry, duplicate: false, superseded: result.superseded };
}

export async function completeHandoff(actor: Actor, id: string, note?: string): Promise<{ entry: EntryRow; alreadyDone: boolean }> {
  await guardWrite(actor);
  const e = await resolveEntry(id);
  if (e.kind !== "handoff") throw new RelayError(400, "not_a_handoff", `${shortId(e.id)} is a ${e.kind}, not a handoff.`);
  if (e.handoff_state === "done") return { entry: e, alreadyDone: true };
  const cleanNote = (note ?? "").trim().slice(0, 4000) || null;
  if (cleanNote) {
    const secret = findSecret(cleanNote);
    if (secret) throw new RelayError(422, "looks_sensitive", `The note looks like it contains ${secret}. Leave that detail out.`);
  }
  // Only an open handoff can be completed, so a second completer can't overwrite the first one's note.
  const rows = await writeQuery(
    db().unsafe<EntryRow[]>(
      `update relay.entries set handoff_state = 'done', completed_at = now(), completed_by = $2, completion_note = $3,
          stale_since = null, updated_at = now(), last_actor = $2
        where id = $1 and handoff_state = 'open' returning ${COLUMNS}`,
      [e.id, actor.reader, cleanNote],
    ),
  );
  if (!rows.length) return { entry: await resolveEntry(e.id), alreadyDone: true };
  return { entry: rows[0], alreadyDone: false };
}

export async function reopenHandoff(actor: Actor, id: string): Promise<EntryRow> {
  await guardWrite(actor);
  const e = await resolveEntry(id);
  if (e.kind !== "handoff") throw new RelayError(400, "not_a_handoff", `${shortId(e.id)} is not a handoff.`);
  const rows = await writeQuery(
    db().unsafe<EntryRow[]>(
      `update relay.entries set handoff_state = 'open', completed_at = null, completed_by = null, completion_note = null,
          updated_at = now(), last_actor = $2 where id = $1 returning ${COLUMNS}`,
      [e.id, actor.reader],
    ),
  );
  return rows[0];
}

export async function archiveEntry(actor: Actor, id: string, reason?: string): Promise<{ entry: EntryRow; alreadyArchived: boolean }> {
  await guardWrite(actor);
  const e = await resolveEntry(id);
  if (e.archived_at) return { entry: e, alreadyArchived: true };
  const row = await archiveRow(actor, e.id, (reason ?? "").trim().slice(0, 500) || null);
  if (!row) return { entry: await resolveEntry(e.id), alreadyArchived: true };
  return { entry: row, alreadyArchived: false };
}

/** Archives one entry if it is still active. Returns null when someone else archived it first. */
async function archiveRow(actor: Actor, id: string, reason: string | null): Promise<EntryRow | null> {
  const rows = await writeQuery(
    db().unsafe<EntryRow[]>(
      `update relay.entries set archived_at = now(), archived_by = $2, archive_reason = $3, updated_at = now(), last_actor = $2
        where id = $1 and archived_at is null returning ${COLUMNS}`,
      [id, actor.reader, reason],
    ),
  );
  return rows[0] ?? null;
}

/** How two texts are compared for duplicates: capitals and runs of spaces or line breaks don't count. */
function sameText(s: string): string {
  return s.trim().replace(/[ \t\n\r\f\v]+/g, " ").toLowerCase();
}

export async function restoreEntry(actor: Actor, id: string): Promise<EntryRow> {
  await guardWrite(actor);
  const e = await resolveEntry(id);
  const rows = await writeQuery(
    db().unsafe<EntryRow[]>(
      `update relay.entries set archived_at = null, archived_by = null, archive_reason = null, updated_at = now(), last_actor = $2
        where id = $1 returning ${COLUMNS}`,
      [e.id, actor.reader],
    ),
  );
  return rows[0];
}

/* ---------- Reads ---------- */

export async function searchEntries(input: SearchInput): Promise<EntryRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (!input.include_archived) where.push("archived_at is null");
  if (input.kind) where.push(`kind = ${p(input.kind)}`);
  if (input.area) where.push(`area = ${p(normalizeArea(input.area))}`);
  // Private areas only show up when the search names one of them.
  const hidden = input.area ? [] : privateAreas();
  if (hidden.length) where.push(`area <> all(${p(hidden)}::text[])`);
  if (input.author) where.push(`author = ${p(input.author)}`);
  if (input.assignee) where.push(`assignee = ${p(input.assignee)}`);
  if (input.open_handoffs_only) where.push(`kind = 'handoff' and handoff_state = 'open'`);

  const q = (input.query ?? "").trim();
  let order = "updated_at desc";
  if (q) {
    const tsq = p(q);
    const like = p(`%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`);
    where.push(`(search @@ websearch_to_tsquery('english', ${tsq}) or title ilike ${like} or body ilike ${like} or ${p(q.toLowerCase())} = any(tags))`);
    order = `ts_rank(search, websearch_to_tsquery('english', ${tsq})) desc, updated_at desc`;
  }
  const limit = input.limit ?? 20;
  return readQuery(() =>
    db().unsafe<EntryRow[]>(
      `select ${COLUMNS} from relay.entries ${where.length ? "where " + where.join(" and ") : ""} order by ${order} limit ${limit}`,
      params as never[],
    ),
  );
}

export interface AreaSummary {
  area: string;
  entries: number;
  last_activity: Date;
}

export async function listAreas(limit = 60, exclude: string[] = []): Promise<AreaSummary[]> {
  const rows = await readQuery(() =>
    db().unsafe<Array<{ area: string; entries: number; last_activity: Date }>>(
      `select area, count(*)::int as entries, max(updated_at) as last_activity
         from relay.entries where archived_at is null and area <> all($2::text[])
        group by area order by max(updated_at) desc limit $1`,
      [limit, exclude] as never[],
    ),
  );
  return rows;
}

export { COLUMNS as ENTRY_COLUMNS };
