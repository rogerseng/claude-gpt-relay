import { resolveEntry, serializeEntry } from "@/lib/entries";
import { json, withActor } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = withActor<{ params: Promise<{ id: string }> }>(async (_req, _actor, { params }) => {
  const { id } = await params;
  return json({ ok: true, entry: serializeEntry(await resolveEntry(id)) });
});
