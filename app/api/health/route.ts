import { checkHealth } from "@/lib/health";
import { json } from "@/lib/http";
import { timezone } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Public health check. 200 when Cerebro works (status "ok", or "degraded" with warnings), 503 when it is down.
 * Shows no secrets and no raw database errors; those go to the Vercel log.
 */
export async function GET() {
  const h = await checkHealth();
  return json({ ok: h.status !== "down", ...h, timezone: timezone() }, h.status === "down" ? 503 : 200);
}
