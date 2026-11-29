import { db } from "@/lib/db";
import { REQUIRED_ENV, env, timezone } from "@/lib/env";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const missing = REQUIRED_ENV.filter((k) => !env(k));
  let database = "not checked";
  let schema = false;
  if (env("DATABASE_URL")) {
    try {
      const [row] = await db()`select to_regclass('relay.entries') is not null as ok`;
      schema = !!row?.ok;
      database = schema ? "connected" : "connected, but the relay schema is missing (run supabase/migrations/0001_relay.sql)";
    } catch (err) {
      database = `cannot connect: ${(err as Error).message}`;
    }
  }
  const ok = missing.length === 0 && schema;
  return json({ ok, database, missing_env: missing, timezone: timezone() }, ok ? 200 : 503);
}
