import { completeHandoff, serializeEntry } from "@/lib/entries";
import { json, readJson, withActor } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = withActor<{ params: Promise<{ id: string }> }>(async (req, actor, { params }) => {
  const { id } = await params;
  const body = await readJson(req);
  const note = typeof body.note === "string" ? body.note : undefined;
  const r = await completeHandoff(actor, id, note);
  return json({ ok: true, already_done: r.alreadyDone, entry: serializeEntry(r.entry) });
});
