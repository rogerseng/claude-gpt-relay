import { safeEqual } from "@/lib/auth";
import { env } from "@/lib/env";
import { boolParam, handleError, json } from "@/lib/http";
import { runUpkeep } from "@/lib/upkeep";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = env("CRON_SECRET");
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || !given || !safeEqual(given, secret)) {
    return json({ ok: false, error: "unauthorized", message: "Missing or invalid CRON_SECRET." }, 401);
  }
  try {
    const force = boolParam(new URL(req.url).searchParams.get("force")) ?? false;
    const result = await runUpkeep({ force, trigger: force ? "manual" : "cron" });
    return json({ ok: true, ...result });
  } catch (err) {
    return handleError(err);
  }
}
