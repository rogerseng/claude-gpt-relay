import "server-only";
import { env } from "./env";

/**
 * A live, read-only window into Roger's own Makado account, through Makado's MCP server and a read-only Makado key.
 * Nothing Makado returns is saved: not in the database, not in the logs. Only the five Makado tools below can ever be
 * called, so even a key that could write would only be used to read.
 */
const MAKADO_READ_TOOLS = {
  upcoming: "upcoming",
  projects: "list_projects",
  search: "search",
  project: "fetch",
  note: "get_note",
} as const;

export type MakadoLookup = keyof typeof MAKADO_READ_TOOLS;

export const MAKADO_NOT_CONNECTED =
  "Makado isn't connected to Cerebro yet. Roger adds a read-only Makado key as MAKADO_TOKEN in Vercel. Until then, ask Roger or GPT for the current plan.";

export function makadoConnected(): boolean {
  return !!env("MAKADO_TOKEN");
}

export class MakadoError extends Error {}

/** Calls one of Makado's read tools and returns its text, minus anything from a hidden workspace, or throws MakadoError. */
export async function makadoLookup(lookup: MakadoLookup, args: Record<string, unknown>, timeoutMs = 20000): Promise<string> {
  if (!env("MAKADO_TOKEN")) throw new MakadoError(MAKADO_NOT_CONNECTED);
  const tool = MAKADO_READ_TOOLS[lookup];
  if (!tool) throw new MakadoError("Cerebro only reads from Makado.");
  const started = Date.now();
  const text = await callMakado(tool, args, timeoutMs);
  if (!hiddenWords().length) return text;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  const hidden = await hiddenProjectIds(Math.max(1000, timeoutMs - (Date.now() - started)));
  return JSON.stringify(withoutHidden(lookup, data, hidden), null, 1);
}

/**
 * Workspaces Cerebro leaves out, matched by words in their name. Default "demo", so Makado's sample workspace never
 * shows up as real plans. MAKADO_HIDE_WORKSPACES takes a comma-separated list; "none" shows every workspace.
 */
function hiddenWords(): string[] {
  const raw = env("MAKADO_HIDE_WORKSPACES") ?? "demo";
  if (raw.trim().toLowerCase() === "none") return [];
  return raw.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
}

function isHiddenWorkspace(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const n = name.toLowerCase();
  return hiddenWords().some((w) => n.includes(w));
}

type Hidden = { ids: Set<string>; titles: string[]; brands: Set<string> };
/** What's in hidden workspaces (project ids and titles, Demo-only brands). Kept in memory only, for a few minutes. */
let hiddenCache: { at: number; hidden: Hidden } | null = null;
async function hiddenProjectIds(timeoutMs: number): Promise<Hidden> {
  // Only a complete list (published projects included) is cached. A partial one is used once, never kept.
  if (hiddenCache && Date.now() - hiddenCache.at < 5 * 60_000) return hiddenCache.hidden;
  // Makado returns at most 200 projects a call. Ask for active projects too, so a long published history can't push
  // an active Demo project (the kind that shows up in "coming up") past the cutoff and out of the filter.
  type P = { id?: string; title?: string; workspace?: string; brand?: string };
  const started = Date.now();
  const read = async (args: Record<string, unknown>) =>
    (JSON.parse(await callMakado("list_projects", { ...args, limit: 200 }, Math.max(1000, timeoutMs - (Date.now() - started)))) as { projects?: P[] })
      .projects ?? [];
  const active = await read({ include_published: false });
  // Then everything (published too) when time allows, so a search or project lookup can filter older Demo projects.
  let everything: P[] = [];
  let complete = false;
  if (Date.now() - started < timeoutMs / 2) {
    try {
      everything = await read({ include_published: true });
      complete = true;
    } catch {
      // The active list is enough for this answer; the next lookup with more time fills the cache.
    }
  }
  const byId = new Map<string, P>();
  for (const p of [...everything, ...active]) if (p.id) byId.set(p.id, p);
  const list = [...byId.values()];
  const off = list.filter((p) => p.id && isHiddenWorkspace(p.workspace));
  const shownBrands = new Set(list.filter((p) => !isHiddenWorkspace(p.workspace)).map((p) => p.brand));
  const hidden: Hidden = {
    ids: new Set(off.map((p) => p.id as string)),
    titles: off.map((p) => p.title ?? "").filter((t) => t.length > 3),
    brands: new Set(off.map((p) => p.brand ?? "").filter((b) => b && !shownBrands.has(b))),
  };
  if (complete) hiddenCache = { at: Date.now(), hidden };
  return hidden;
}

/** Drops every item that belongs to a hidden workspace, anywhere in Makado's answer. */
function withoutHidden(lookup: MakadoLookup, data: unknown, h: Hidden): unknown {
  const hidden = h.ids;
  const gone = (x: unknown) => {
    if (!x || typeof x !== "object") return false;
    const o = x as { id?: string; title?: unknown; workspace?: unknown };
    if (hidden.has(o.id ?? "") || isHiddenWorkspace(o.workspace)) return true;
    return (o.id ?? "").startsWith("brand:") && typeof o.title === "string" && h.brands.has(o.title);
  };
  if (lookup === "note" && data && typeof data === "object") {
    const d = data as { project?: { id?: string } | null };
    if (hidden.has(d.project?.id ?? "")) return { note: "That's in Roger's Demo workspace, which Cerebro leaves out. It isn't a real plan." };
    return data;
  }
  if (lookup === "project" && data && typeof data === "object") {
    const d = data as { id?: string; metadata?: { workspace?: unknown; projects?: unknown[] } };
    const meta = d.metadata;
    const brandAllHidden = Array.isArray(meta?.projects) && meta.projects.length > 0 && meta.projects.every(gone);
    if (gone(d) || isHiddenWorkspace(meta?.workspace) || brandAllHidden)
      return { note: "That's in Roger's Demo workspace, which Cerebro leaves out. It isn't a real plan." };
    const out = walk(data) as { text?: unknown };
    if (typeof out.text === "string")
      out.text = out.text.split("\n").filter((line) => !h.titles.some((t) => line.includes(t))).join("\n");
    return out;
  }
  return walk(data);

  function walk(x: unknown): unknown {
    if (Array.isArray(x)) return x.filter((i) => !gone(i)).map(walk);
    if (x && typeof x === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(x)) out[k] = walk(v);
      if (typeof out.count === "number" && Array.isArray(out.projects)) out.count = out.projects.length;
      return out;
    }
    return x;
  }
}

async function callMakado(tool: string, args: Record<string, unknown>, timeoutMs: number): Promise<string> {
  const token = env("MAKADO_TOKEN");
  if (!token) throw new MakadoError(MAKADO_NOT_CONNECTED);
  const url = env("MAKADO_MCP_URL") ?? "https://makado.app/api/mcp";
  const started = Date.now();
  const attempt = (ms: number) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
      signal: AbortSignal.timeout(ms),
      cache: "no-store",
    });
  let res: Response | null = null;
  try {
    res = await attempt(timeoutMs);
  } catch {
    res = null;
  }
  // These are reads, so one more try is safe: after a dropped request or a Makado server error, if time allows.
  const left = timeoutMs - (Date.now() - started);
  if ((!res || res.status >= 500) && left >= 2500) {
    await res?.body?.cancel().catch(() => {});
    try {
      res = await attempt(left);
    } catch {
      res = null;
    }
  }
  if (!res) throw new MakadoError("Makado didn't answer in time. Try again in a moment.");
  if (res.status === 401) throw new MakadoError("Makado didn't accept Cerebro's key. Roger may need to make a new read-only key in Makado, Settings, Connections.");
  if (!res.ok) throw new MakadoError(`Makado answered with an error (${res.status}). Try again in a moment.`);
  const body = (await res.json().catch(() => null)) as {
    result?: { content?: Array<{ type: string; text?: string }>; isError?: boolean };
    error?: { message?: string };
  } | null;
  if (!body || body.error) throw new MakadoError(body?.error?.message ?? "Makado sent an answer Cerebro couldn't read.");
  const text = (body.result?.content ?? []).map((c) => c.text ?? "").join("\n").trim();
  if (body.result?.isError) throw new MakadoError(text || "Makado couldn't do that lookup.");
  return text || "Makado had nothing to show for that.";
}

/** A short "coming up" block for the briefing. Never slows the briefing down: gives up after a few seconds and says so. */
export async function makadoBriefingBlock(today: string): Promise<string | null> {
  if (env("MAKADO_IN_BRIEFING") !== "1" || !makadoConnected()) return null;
  try {
    const text = await makadoLookup("upcoming", { days: 7, today }, 3000);
    type Item = { date?: string; what?: string; project?: string };
    let data: { late?: Item[]; coming?: Item[] };
    try {
      data = JSON.parse(text);
    } catch {
      return text.split("\n").slice(0, 12).join("\n");
    }
    const day = (d?: string) =>
      d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "";
    const line = (i: Item, late: boolean) => `- ${day(i.date)} · ${i.what ?? ""} · ${i.project ?? ""}${late ? " (late)" : ""}`;
    const late = (data.late ?? []).map((i) => line(i, true));
    const coming = (data.coming ?? []).map((i) => line(i, false));
    const all = [...late, ...coming];
    if (!all.length) return "Nothing due in the next 7 days.";
    const shown = all.slice(0, 12);
    return shown.join("\n") + (all.length > shown.length ? `\n- …${all.length - shown.length} more with makado_upcoming.` : "");
  } catch (err) {
    return `Couldn't reach Makado just now (${err instanceof Error ? err.message : "no answer"}). Use makado_upcoming.`;
  }
}

/** What both assistants are told about Makado, in the MCP instructions and at the foot of every briefing. */
export const MAKADO_RULE =
  "Makado is the source of truth for video plans. Before any video or production work, and before answering about a video's title, thumbnail or cover text, script, shots or filming date, look it up live with makado_search and makado_project (or makado_upcoming for what's due) instead of relying on memory or older Cerebro notes. Makado snapshots saved in Cerebro before Dec 3, 2026 may be out of date. These lookups only read: make changes in Makado itself (GPT has its own Makado connector for that).";
