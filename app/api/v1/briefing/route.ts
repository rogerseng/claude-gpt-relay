import { buildBriefing, renderBriefingText } from "@/lib/briefing";
import { boolParam, json, withActor } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = withActor(async (req, actor) => {
  const url = new URL(req.url);
  const b = await buildBriefing(actor, {
    peek: boolParam(url.searchParams.get("peek")),
    full: boolParam(url.searchParams.get("full")),
    // If the caller gave up (the Claude Code hook stops waiting after 8 s), don't mark anything as seen.
    signal: req.signal,
  });
  if (url.searchParams.get("format") === "text") {
    return new Response(renderBriefingText(b, { toolHint: actor.assistant === "claude" ? "rest" : undefined }), {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  return json(b);
});
