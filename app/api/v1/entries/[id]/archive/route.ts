import { archiveEntry, serializeEntry } from "@/lib/entries";
import { json, readJson, withActor } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = withActor<{ params: Promise<{ id: string }> }>(async (req, actor, { params }) => {
  const { id } = await params;
  const body = await readJson(req);
  const reason = typeof body.reason === "string" ? body.reason : undefined;
  const r = await archiveEntry(actor, id, reason);
  return json({ ok: true, already_archived: r.alreadyArchived, entry: serializeEntry(r.entry) });
});
