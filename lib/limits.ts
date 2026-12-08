import { createHash } from "node:crypto";
import type { Actor } from "./auth";
import { db, withTimeout } from "./db";
import { RelayError } from "./errors";

/**
 * Rate limits, kept in Postgres so they hold across serverless instances. They protect Cerebro from guessing and
 * from a runaway loop; normal use never comes close. Every check fails open: if the limiter itself can't answer
 * quickly, the request goes ahead rather than Cerebro going down with it.
 */
export const LIMITS = {
  /** Dashboard password attempts from one address. */
  loginPerIp: { max: 10, windowSec: 15 * 60 },
  /** Dashboard password attempts from everywhere together. */
  loginAll: { max: 60, windowSec: 60 * 60 },
  /** Wrong tokens from one address (MCP, REST, widget, export). Valid tokens are never blocked by this. */
  badTokenPerIp: { max: 30, windowSec: 10 * 60 },
  /** Saves, completes, archives and reopens by one assistant. The busiest real hour so far had 52. */
  writesPerAssistant: { max: 400, windowSec: 60 * 60 },
} as const;

type Limit = { max: number; windowSec: number };

export interface LimitResult {
  ok: boolean;
  hits: number;
  retryAfterSec: number;
}

/** The caller's address, hashed so raw IPs are never stored. */
export function clientKey(req: Request): string {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
  return createHash("sha256").update("cerebro-ip:" + ip).digest("base64url").slice(0, 16);
}

/** Count one hit against a bucket and say whether it is still within the limit. */
export async function hit(bucket: string, limit: Limit): Promise<LimitResult> {
  try {
    const [row] = await withTimeout(
      db()<Array<{ hits: number; window_start: Date }>>`
        insert into relay.rate_limits as r (bucket, window_start, hits) values (${bucket}, now(), 1)
        on conflict (bucket) do update set
          window_start = case when r.window_start <= now() - make_interval(secs => ${limit.windowSec}) then now() else r.window_start end,
          hits         = case when r.window_start <= now() - make_interval(secs => ${limit.windowSec}) then 1 else r.hits + 1 end
        returning hits, window_start`,
      2500,
    );
    const ok = row.hits <= limit.max;
    const retryAfterSec = Math.max(1, Math.ceil((new Date(row.window_start).getTime() + limit.windowSec * 1000 - Date.now()) / 1000));
    if (!ok && row.hits === limit.max + 1) await noteLimited(bucket.split(":")[0], bucket);
    return { ok, hits: row.hits, retryAfterSec };
  } catch (err) {
    console.error(`rate limit check skipped (${bucket}):`, err instanceof Error ? err.message : err);
    return { ok: true, hits: 0, retryAfterSec: 0 };
  }
}

/** Remember that a limit was reached, so the health check and the briefing can say so. */
async function noteLimited(kind: string, bucket: string) {
  console.warn(`rate limit reached: ${bucket}`);
  try {
    await withTimeout(
      db()`
        insert into relay.heartbeats (name, at, detail) values (${"limited:" + kind}, now(), ${db().json({ count: 1 })})
        on conflict (name) do update set at = now(),
          detail = jsonb_build_object('count', case when relay.heartbeats.at > now() - interval '24 hours'
                                                   then coalesce((relay.heartbeats.detail->>'count')::int, 0) + 1 else 1 end)`,
      2500,
    );
  } catch {}
}

/** Record a wrong token from this address. Returns a 429 response once the address is over the limit. */
export async function badTokenResponse(req: Request, fallback: () => Response): Promise<Response> {
  const r = await hit(`badtoken:${clientKey(req)}`, LIMITS.badTokenPerIp);
  if (r.ok) return fallback();
  return new Response(JSON.stringify({ ok: false, error: "rate_limited", message: "Too many wrong tokens from this address. Try again later." }), {
    status: 429,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "retry-after": String(r.retryAfterSec) },
  });
}

/** Stop a runaway loop: Claude and GPT each get a generous hourly allowance of writes. Roger and upkeep are never limited. */
export async function guardWrite(actor: Actor): Promise<void> {
  if (actor.assistant !== "claude" && actor.assistant !== "chatgpt") return;
  const r = await hit(`writes:${actor.assistant}`, LIMITS.writesPerAssistant);
  if (!r.ok) {
    throw new RelayError(
      429,
      "rate_limited",
      `Cerebro has taken ${LIMITS.writesPerAssistant.max} writes from ${actor.assistant === "claude" ? "Claude" : "GPT"} this hour, which looks like a loop, so it is pausing writes for about ${Math.ceil(r.retryAfterSec / 60)} minutes. Nothing was saved. Tell Roger.`,
    );
  }
}

/** Mark that something regular just happened (e.g. "backup"). Never throws. */
export async function beat(name: string, detail: Record<string, unknown> = {}): Promise<void> {
  try {
    await withTimeout(
      db()`insert into relay.heartbeats (name, at, detail) values (${name}, now(), ${db().json(detail as never)})
           on conflict (name) do update set at = now(), detail = excluded.detail`,
      3000,
    );
  } catch (err) {
    console.error(`heartbeat ${name} not recorded:`, err instanceof Error ? err.message : err);
  }
}
