import "server-only";
import { env } from "./env";

/**
 * A live, read-only window into Roger's own Makado account, through Makado's MCP server and a read-only Makado key.
 * Nothing Makado returns is saved: not in the database, not in the logs. Only the four Makado tools below can ever be
 * called, so even a key that could write would only be used to read.
 */
const MAKADO_READ_TOOLS = {
  upcoming: "upcoming",
  projects: "list_projects",
  search: "search",
  project: "fetch",
} as const;

export type MakadoLookup = keyof typeof MAKADO_READ_TOOLS;

export const MAKADO_NOT_CONNECTED =
  "Makado isn't connected to Cerebro yet. Roger adds a read-only Makado key as MAKADO_TOKEN in Vercel. Until then, ask Roger or GPT for the current plan.";

export function makadoConnected(): boolean {
  return !!env("MAKADO_TOKEN");
}

export class MakadoError extends Error {}

/** Calls one of Makado's read tools and returns its text, or throws MakadoError with a plain message. */
export async function makadoLookup(lookup: MakadoLookup, args: Record<string, unknown>, timeoutMs = 20000): Promise<string> {
  const token = env("MAKADO_TOKEN");
  if (!token) throw new MakadoError(MAKADO_NOT_CONNECTED);
  const tool = MAKADO_READ_TOOLS[lookup];
  if (!tool) throw new MakadoError("Cerebro only reads from Makado.");
  const url = env("MAKADO_MCP_URL") ?? "https://makado.app/api/mcp";
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    throw new MakadoError("Makado didn't answer in time. Try again in a moment.");
  }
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
    const lines = text.split("\n").filter((l) => l.trim());
    const shown = lines.slice(0, 12);
    return shown.join("\n") + (lines.length > shown.length ? "\n…more with makado_upcoming." : "");
  } catch (err) {
    return `Couldn't reach Makado just now (${err instanceof Error ? err.message : "no answer"}). Use makado_upcoming.`;
  }
}

/** What both assistants are told about Makado, in the MCP instructions and at the foot of every briefing. */
export const MAKADO_RULE =
  "Makado is the source of truth for video plans. Before any video or production work, and before answering about a video's title, thumbnail or cover text, script, shots or filming date, look it up live with makado_search and makado_project (or makado_upcoming for what's due) instead of relying on memory or older Cerebro notes. Makado snapshots saved in Cerebro before Dec 3, 2026 may be out of date. These lookups only read: make changes in Makado itself (GPT has its own Makado connector for that).";
