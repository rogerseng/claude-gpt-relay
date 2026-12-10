import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Actor } from "./auth";
import { timezone } from "./env";
import { buildBriefing, renderBriefingText } from "./briefing";
import {
  ASSIGNEES,
  AUTHORS,
  KINDS,
  archiveEntry,
  completeHandoff,
  resolveEntry,
  saveEntry,
  searchEntries,
  serializeEntry,
  shortId,
  type EntryRow,
} from "./entries";
import { RelayError } from "./errors";
import { formatWhen, readerName } from "./briefing";
import { MAKADO_RULE, MakadoError, makadoLookup, type MakadoLookup } from "./makado";

const SIDES = {
  claude: {
    key: "claude",
    name: "Claude",
    intro: `Cerebro (formerly Relay) is the shared memory between you (Claude) and GPT, Roger's business assistant in ChatGPT. Older notes may call you Cody and GPT Jarvis or Kendall; those mean the same assistants.`,
  },
  chatgpt: {
    key: "chatgpt",
    name: "GPT",
    intro: `You are GPT, Roger's business assistant in ChatGPT, for business, planning, brand deals and content (YouTube videos, scripts, posting). Cerebro (formerly Relay) is the shared memory between you and Claude (code, app builds, long documents, anything technical). Older notes may call you Jarvis or Kendall and Claude Cody.`,
  },
} as const;

/** Cerebro's instructions, written for whichever assistant is connecting. */
export function mcpInstructions(actor: Pick<Actor, "assistant">): string {
  const me = actor.assistant === "chatgpt" ? SIDES.chatgpt : SIDES.claude;
  const other = actor.assistant === "chatgpt" ? { key: "claude", name: "Claude" } : { key: "chatgpt", name: "GPT" };
  return `${me.intro} Roger uses both, and Cerebro keeps you up to date with each other so he never has to copy anything between you. The tools keep their relay_ names so nothing that already uses them breaks.

1. Check in first. At the start of any work conversation (business, a project, planning, content, code), call relay_briefing before your first substantive reply. It shows handoffs assigned to you, what ${other.name} or Roger saved since your last check, each project's status, and Roger's standing preferences. Follow the preferences. Skip it only for quick, unrelated questions.

2. Save as you go, without being asked. Call relay_save whenever:
   - a decision is made (kind "decision")
   - a project's status changes: shipped, blocked, moved, next step agreed (kind "status")
   - you learn a durable fact: a date, a contact's role, a price, a constraint (kind "fact")
   - Roger states how he likes things done (kind "preference")
   - there is work for ${other.name} or Roger to pick up (kind "handoff" with assignee "${other.key}", "roger" or "any")
   A handoff that cannot wait (stop, cancel or hold something already scheduled, or anything with a deadline within a day) gets the tag "urgent" and a title that starts with the deadline, e.g. "Before Dec 4 5:00 PM MT: cancel the Instagram recap". The briefing puts urgent handoffs at the very top.
   Write each entry so it makes sense on its own months from now. One idea per entry. Reuse the area names the briefing lists.

3. Urgent first. If the briefing has an "URGENT: do these first" section, handle those handoffs before any other work, including the task this conversation was opened for, and tell Roger what you did.

4. Close the loop. When you finish a handoff, call relay_complete_handoff with a short note on what you did.

5. If you save something wrong, archive it with relay_archive. When a fact or preference changes, save the new one with supersedes set to the old ID.

Never save passwords, API keys, tokens, or card, bank or government ID numbers. If Roger says "save that to Cerebro" (or Relay), save it right away.

6. ${MAKADO_RULE}`;
}

export const MCP_INSTRUCTIONS = mcpInstructions({ assistant: "claude" });

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

function describeEntry(e: EntryRow, full = true): string {
  const head = `[${shortId(e.id)}] ${e.kind}${e.kind === "handoff" ? ` for ${e.assignee} (${e.handoff_state})` : ""} · ${e.area} · ${e.title}`;
  const meta = `Saved by ${serializeEntry(e).saved_by}, ${formatWhen(e.created_at)}${
    e.updated_at.getTime() - e.created_at.getTime() > 1000 ? `, updated ${formatWhen(e.updated_at)}` : ""
  }${e.archived_at ? `. ARCHIVED${e.archive_reason ? `: ${e.archive_reason}` : ""}` : ""}`;
  const body = e.body ? (full ? e.body : e.body.length > 300 ? e.body.slice(0, 300) + " …" : e.body) : "";
  const done = e.completed_at ? `Done by ${readerName(e.completed_by)} ${formatWhen(e.completed_at)}${e.completion_note ? `: ${e.completion_note}` : ""}` : "";
  return [head, meta, body, done, e.tags.length ? `Tags: ${e.tags.join(", ")}` : ""].filter(Boolean).join("\n");
}

async function guarded(fn: () => Promise<ReturnType<typeof text>>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof RelayError) return fail(err.message);
    console.error(err);
    return fail("Cerebro hit an unexpected error. Try again in a moment.");
  }
}

/**
 * The relay_* tool names are permanent: Claude Code permissions, scheduled tasks and GPT's instructions use them.
 * Set CEREBRO_TOOL_ALIASES=1 to also offer each tool as cerebro_* (same handler) once clients are ready to move.
 */
function withCerebroAliases(server: McpServer): McpServer {
  if (process.env.CEREBRO_TOOL_ALIASES !== "1") return server;
  const register = server.registerTool.bind(server) as (...a: unknown[]) => unknown;
  (server as unknown as { registerTool: (...a: unknown[]) => unknown }).registerTool = (name: unknown, ...rest: unknown[]) => {
    const out = register(name, ...rest);
    if (typeof name === "string" && name.startsWith("relay_")) register(name.replace(/^relay_/, "cerebro_"), ...rest);
    return out;
  };
  return server;
}

export function buildMcpServer(actor: Actor): McpServer {
  const server = withCerebroAliases(new McpServer({ name: "relay", title: "Cerebro", version: "1.1.0" }, { instructions: mcpInstructions(actor) }));
  const otherName = actor.assistant === "chatgpt" ? "Claude" : "GPT";

  server.registerTool(
    "relay_briefing",
    {
      title: "Cerebro intelligence briefing",
      description:
        "Check in with Cerebro. Call this at the start of every work conversation, before your first substantive reply. " +
        `Returns handoffs assigned to you, everything ${otherName} or Roger saved since your last check, project status, and Roger's standing preferences. ` +
        "It is compact by default: general preferences, urgent items and anything new come in full; preferences for one area, older handoffs and project status come as a title line. " +
        "Read an item with relay_get or relay_search before you act on it, and read an area's preferences in full (relay_search kind preference, with the area) before working in that area.",
      inputSchema: {
        peek: z.boolean().optional().describe("true to look without marking items as seen. Normally leave this off."),
        full: z.boolean().optional().describe("true to get every item's body at once. Much longer; use only when Roger asks for the full briefing."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ peek, full }) => guarded(async () => text(renderBriefingText(await buildBriefing(actor, { peek, full }), { toolHint: "mcp" }))),
  );

  server.registerTool(
    "relay_save",
    {
      title: "Save to Cerebro",
      description:
        `Save something to the shared memory so ${otherName} (and future you) knows it. Do this on your own, without being asked, ` +
        "whenever a decision is made, a project's status changes, you learn a durable fact, Roger states a preference, " +
        `or there is work for ${otherName} or Roger (a handoff). One idea per entry, written to make sense on its own.`,
      inputSchema: {
        kind: z.enum(KINDS).describe("decision, fact, preference, status (current state of a project), handoff (work for someone), or note"),
        area: z.string().max(80).describe("Lowercase slug for the project or topic, e.g. makado, brand-deals, youtube. Reuse names from the briefing."),
        title: z.string().min(1).max(200).describe("One line that says the whole thing, e.g. 'Makado beta moved to January'"),
        body: z.string().max(20000).optional().describe("Details, reasons, numbers, links, next steps"),
        assignee: z.enum(ASSIGNEES).optional().describe("Handoffs only: who should do it (chatgpt, claude, roger or any)"),
        tags: z.array(z.string().max(40)).max(12).optional().describe('Optional labels. On a handoff, the tag "urgent" puts it at the very top of the assignee\'s next briefing: use it for stop, cancel or hold requests and anything due within a day.'),
        supersedes: z.string().max(36).optional().describe("ID of an older entry this replaces. The old one gets archived."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) =>
      guarded(async () => {
        const r = await saveEntry(actor, args);
        if (r.duplicate) {
          let dup = `Already in Cerebro as [${shortId(r.entry.id)}]. Nothing new saved.`;
          if (r.superseded) dup += `\nArchived the entry it replaces: [${shortId(r.superseded.id)}] ${r.superseded.title}`;
          return text(dup);
        }
        let msg = `Saved [${shortId(r.entry.id)}] ${r.entry.kind} · ${r.entry.area} · ${r.entry.title}`;
        if (r.entry.kind === "handoff") msg += `\nAssigned to ${r.entry.assignee}. It will show up in their next briefing.`;
        if (r.superseded) msg += `\nArchived the entry it replaces: [${shortId(r.superseded.id)}] ${r.superseded.title}`;
        return text(msg);
      }),
  );

  server.registerTool(
    "relay_search",
    {
      title: "Search Cerebro",
      description:
        "Search the shared memory by words, kind, area or author. Use it before answering questions about past decisions, " +
        "rates, dates or project history, and to find an ID to complete or archive. " +
        "Private areas (Roger's church work, area ward-clerk) are left out unless you set area to one of them.",
      inputSchema: {
        query: z.string().max(300).optional().describe("Words to look for. Leave empty to list recent entries."),
        kind: z.enum(KINDS).optional(),
        area: z.string().max(80).optional().describe("Only this area. Name a private area such as ward-clerk here to search it."),
        author: z.enum(AUTHORS).optional().describe("Who saved it"),
        assignee: z.enum(ASSIGNEES).optional().describe("Handoffs assigned to this person"),
        open_handoffs_only: z.boolean().optional(),
        include_archived: z.boolean().optional(),
        limit: z.number().int().min(1).max(100).optional().describe("Default 20"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) =>
      guarded(async () => {
        const rows = await searchEntries(args);
        if (!rows.length) return text("No matching entries.");
        return text(`${rows.length} result${rows.length === 1 ? "" : "s"}:\n\n` + rows.map((e) => describeEntry(e, false)).join("\n\n"));
      }),
  );

  server.registerTool(
    "relay_get",
    {
      title: "Get a Cerebro entry",
      description: "Read one entry in full by its ID (the first 8 characters are enough).",
      inputSchema: { id: z.string().min(8).max(36) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => guarded(async () => text(describeEntry(await resolveEntry(id)))),
  );

  server.registerTool(
    "relay_complete_handoff",
    {
      title: "Complete a handoff",
      description: "Mark a handoff done once the work is finished, with a short note on what you did. The other assistant sees it in its next briefing.",
      inputSchema: {
        id: z.string().min(8).max(36),
        note: z.string().max(4000).optional().describe("What was done, where it lives, anything left over"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ id, note }) =>
      guarded(async () => {
        const r = await completeHandoff(actor, id, note);
        if (r.alreadyDone) {
          const by = r.entry.completed_by ? ` by ${readerName(r.entry.completed_by)}` : "";
          const at = r.entry.completed_at ? ` on ${formatWhen(r.entry.completed_at)}` : "";
          const said = r.entry.completion_note ? `: ${r.entry.completion_note.replace(/[.!?\s]+$/, "")}` : "";
          return text(`[${shortId(r.entry.id)}] was already done${by}${at}${said}. Nothing changed; your note wasn't saved.`);
        }
        return text(`Marked [${shortId(r.entry.id)}] done: ${r.entry.title}`);
      }),
  );

  server.registerTool(
    "relay_archive",
    {
      title: "Archive a Cerebro entry",
      description: "Hide an entry that was saved by mistake or is no longer true. It stays searchable with include_archived and can be restored from the dashboard.",
      inputSchema: {
        id: z.string().min(8).max(36),
        reason: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ id, reason }) =>
      guarded(async () => {
        const r = await archiveEntry(actor, id, reason);
        return text(r.alreadyArchived ? `[${shortId(r.entry.id)}] was already archived.` : `Archived [${shortId(r.entry.id)}] ${r.entry.title}`);
      }),
  );

  // Live, read-only lookups in Roger's own Makado account. Nothing here is saved to Cerebro.
  const makado = (lookup: MakadoLookup, args: Record<string, unknown>) =>
    guarded(async () => {
      try {
        return text(await makadoLookup(lookup, args));
      } catch (err) {
        if (err instanceof MakadoError) return fail(err.message);
        throw err;
      }
    });
  const RO = { readOnlyHint: true, openWorldHint: true } as const;

  server.registerTool(
    "makado_upcoming",
    {
      title: "Makado: coming up",
      description: "Live from Roger's Makado: working dates, drafts due and publish dates in the next days, plus anything late. Use it at the start of video or production work.",
      inputSchema: { days: z.number().int().min(1).max(90).optional().describe("How many days ahead. Default 14.") },
      annotations: RO,
    },
    async ({ days }) => makado("upcoming", { ...(days ? { days } : {}), today: new Intl.DateTimeFormat("en-CA", { timeZone: timezone() }).format(new Date()) }),
  );

  server.registerTool(
    "makado_projects",
    {
      title: "Makado: list projects",
      description: "Live from Roger's Makado: his video projects by priority, with stage and dates. Published ones are left out unless include_published is true. Returns ids for makado_project.",
      inputSchema: {
        status: z.string().max(40).optional().describe("Only this stage, like to-do, filming, editing, in-review, scheduled, waiting-payment or published"),
        brand: z.string().max(80).optional().describe("Only projects for a brand whose name contains this"),
        include_published: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
      annotations: RO,
    },
    async (args) => makado("projects", args),
  );

  server.registerTool(
    "makado_search",
    {
      title: "Makado: search",
      description: "Live from Roger's Makado: find projects, brands, products and project notes by words in their title or name. Returns ids for makado_project and makado_note.",
      inputSchema: { query: z.string().min(1).max(200).describe("Words to look for") },
      annotations: RO,
    },
    async ({ query }) => makado("search", { query }),
  );

  server.registerTool(
    "makado_project",
    {
      title: "Makado: open a project",
      description:
        "Live from Roger's Makado: one project with its dates, stage, brand, products and notes (Ready to Film, Teleprompter Copy, briefs). " +
        "A project with many notes returns the newest whole notes that fit and lists the rest by title and id: read those with makado_note. " +
        'Pass notes "titles" to get only the list of notes, which is the cheap way to find the one you need. ' +
        'Pass an id from makado_search or makado_projects, like "project:<id>" or "brand:<id>". Read this before answering about a video\'s plan.',
      inputSchema: { id: z.string().min(3).max(120), notes: z.enum(["full", "titles"]).optional().describe("titles lists the notes without their text") },
      annotations: RO,
    },
    async ({ id, notes }) => makado("project", notes ? { id, notes } : { id }),
  );

  server.registerTool(
    "makado_note",
    {
      title: "Makado: open one project note",
      description: 'Live from Roger\'s Makado: the full text of one note on a project, such as a script or a Ready to Film note. Pass the note id from makado_project or makado_search, like "note:<id>".',
      inputSchema: { id: z.string().min(3).max(120) },
      annotations: RO,
    },
    async ({ id }) => makado("note", { id }),
  );

  return server;
}
