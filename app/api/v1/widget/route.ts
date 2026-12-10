import { isWidgetRequest } from "@/lib/auth";
import { db, withTimeout, inOrder } from "@/lib/db";
import { json } from "@/lib/http";
import { privateAreas } from "@/lib/entries";
import { badTokenResponse } from "@/lib/limits";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const SIDES = [
  { reader: "chatgpt:jarvis", who: "jarvis", name: "GPT", where: "ChatGPT" },
  { reader: "claude:app", who: "cody", name: "Claude", where: "Claude app" },
  { reader: "claude:code", who: "cody", name: "Claude", where: "Claude Code" },
] as const;

const NAME: Record<string, string> = { chatgpt: "GPT", claude: "Claude", roger: "You", any: "Either" };

/** What the Mac widget shows: who is connected, what's waiting, and the latest few things saved. Read only. */
export async function GET(req: Request) {
  if (!isWidgetRequest(req)) return badTokenResponse(req, () => json({ error: "unauthorized" }, 401));
  const sql = db();
  // Private areas (church work) never show on the Mac widget or app.
  const hidden = privateAreas();
  let rows;
  try {
    rows = await withTimeout(inOrder([
    sql<Array<{ reader: string; last_checked_at: Date }>>`select reader, last_checked_at from relay.receipts`,
    sql<Array<{ title: string; author: string; assignee: string | null; created_at: Date }>>`
      select title, author, assignee, created_at from relay.entries
       where kind = 'handoff' and handoff_state = 'open' and archived_at is null and area <> all(${hidden}::text[])
       order by created_at asc limit 5`,
    sql<Array<{ title: string; author: string; kind: string; created_at: Date }>>`
      select title, author, kind, created_at from relay.entries where archived_at is null and area <> all(${hidden}::text[])
       order by created_at desc limit 5`,
    sql<Array<{ active: number }>>`select count(*)::int as active from relay.entries where archived_at is null and area <> all(${hidden}::text[])`,
    ]));
  } catch (err) {
    console.error("widget feed failed:", err instanceof Error ? err.message : err);
    return json({ error: "unavailable" }, 503, { "cache-control": "no-store" });
  }
  const [receipts, waiting, recent, counts] = rows;
  const now = Date.now();
  const connections = SIDES.map((s) => {
    const last = receipts.find((r) => r.reader === s.reader)?.last_checked_at ?? null;
    const hours = last ? (now - new Date(last).getTime()) / 3.6e6 : Infinity;
    return { ...s, state: !last ? "off" : hours < 72 ? "live" : "quiet", lastRead: last };
  });
  return json(
    {
      generatedAt: new Date(),
      connections,
      waiting: waiting.map((w) => ({ title: w.title, from: NAME[w.author] ?? w.author, to: NAME[w.assignee ?? "any"] ?? "Either", at: w.created_at })),
      recent: recent.map((r) => ({ title: r.title, by: NAME[r.author] ?? "Cerebro", who: r.author, kind: r.kind, at: r.created_at })),
      remembered: counts[0]?.active ?? 0,
    },
    200,
    { "cache-control": "no-store" },
  );
}
