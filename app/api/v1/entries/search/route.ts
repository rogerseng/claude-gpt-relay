import { searchEntries, searchInput, serializeEntry } from "@/lib/entries";
import { boolParam, json, withActor } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = withActor(async (req) => {
  const p = new URL(req.url).searchParams;
  const opt = (k: string) => p.get(k) || undefined;
  const input = searchInput.parse({
    query: opt("query") ?? opt("q"),
    kind: opt("kind"),
    area: opt("area"),
    author: opt("author"),
    assignee: opt("assignee"),
    open_handoffs_only: boolParam(p.get("open_handoffs_only")),
    include_archived: boolParam(p.get("include_archived")),
    limit: p.get("limit") ? Number(p.get("limit")) : undefined,
  });
  const rows = await searchEntries(input);
  return json({ ok: true, count: rows.length, entries: rows.map(serializeEntry) });
});
