import { saveEntry, saveInput, serializeEntry } from "@/lib/entries";
import { json, readJson, withActor } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = withActor(async (req, actor) => {
  const input = saveInput.parse(await readJson(req));
  const r = await saveEntry(actor, input);
  return json(
    {
      ok: true,
      duplicate: r.duplicate,
      message: r.duplicate ? "Already in Cerebro. Nothing new saved." : `Saved ${r.entry.kind} ${r.entry.id.slice(0, 8)}.`,
      entry: serializeEntry(r.entry),
      superseded: r.superseded ? serializeEntry(r.superseded) : null,
    },
    r.duplicate ? 200 : 201,
  );
});
