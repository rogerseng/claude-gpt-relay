import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Relay has no OAuth. Answer discovery probes with a plain JSON 404 (and log them) so clients know to connect without sign-in. */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const shown = path.map((p) => (p.startsWith("relay_") ? "[token]" : p)).join("/");
  console.log(`well-known GET /${shown} -> 404 ua=${(req.headers.get("user-agent") ?? "-").slice(0, 60)}`);
  return json({ error: "not_found", message: "Cerebro does not use OAuth. Put the token in the connector URL." }, 404);
}
