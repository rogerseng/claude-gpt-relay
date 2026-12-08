import { db, withTimeout } from "./db";
import { REQUIRED_ENV, env } from "./env";

/** How old the last nightly job can get before the health check warns. Both run once a night. */
export const HEALTH = { upkeepMaxHours: 30, backupMaxHours: 36 };

export interface Health {
  status: "ok" | "degraded" | "down";
  checks: {
    database: "ok" | "unreachable" | "schema_missing" | "not_configured";
    database_ms: number | null;
    settings_missing: number;
    last_upkeep: string | null;
    last_backup: string | null;
  };
  /** Plain sentences for Roger. Empty when all is well. Safe to show publicly: no secrets or raw errors. */
  warnings: string[];
}

const hoursSince = (d: Date | null) => (d ? (Date.now() - new Date(d).getTime()) / 3.6e6 : Infinity);

const LIMIT_LABEL: Record<string, string> = {
  login: "dashboard password attempts",
  badtoken: "wrong tokens",
  writes: "writes from one assistant (possible loop)",
};

/** Is Cerebro healthy? Used by /api/health (watched every 30 minutes from GitHub) and by every briefing. */
export async function checkHealth(): Promise<Health> {
  const missing = REQUIRED_ENV.filter((k) => !env(k)).length;
  const warnings: string[] = [];
  const checks: Health["checks"] = {
    database: "not_configured",
    database_ms: null,
    settings_missing: missing,
    last_upkeep: null,
    last_backup: null,
  };
  if (missing) warnings.push(`${missing} required setting${missing === 1 ? " is" : "s are"} missing on Vercel.`);
  if (!env("DATABASE_URL")) return { status: "down", checks, warnings };

  const started = Date.now();
  try {
    const sql = db();
    const [row] = await withTimeout(
      sql<Array<{ schema: boolean; limits: boolean; upkeep: Date | null; backup: Date | null }>>`
        select to_regclass('relay.entries') is not null as schema,
               to_regclass('relay.heartbeats') is not null as limits,
               (select max(ran_at) from relay.upkeep_runs where trigger = 'cron') as upkeep`,
      6000,
    );
    checks.database_ms = Date.now() - started;
    if (!row.schema) {
      checks.database = "schema_missing";
      warnings.push("The database is reachable but Cerebro's tables are missing.");
      return { status: "down", checks, warnings };
    }
    checks.database = "ok";
    checks.last_upkeep = row.upkeep ? new Date(row.upkeep).toISOString() : null;
    if (hoursSince(row.upkeep) > HEALTH.upkeepMaxHours) warnings.push("Nightly upkeep has not run in over a day.");

    if (!row.limits) {
      warnings.push("Rate limits and backup tracking are not set up: run supabase/migrations/0002_limits.sql.");
    } else {
      const beats = await withTimeout(
        sql<Array<{ name: string; at: Date; detail: { count?: number } }>>`
          select name, at, detail from relay.heartbeats where name = 'export' or (name like 'limited:%' and at > now() - interval '24 hours')`,
        4000,
      );
      const backup = beats.find((b) => b.name === "export")?.at ?? null;
      checks.last_backup = backup ? new Date(backup).toISOString() : null;
      if (hoursSince(backup) > HEALTH.backupMaxHours) {
        warnings.push(
          backup
            ? "The nightly backup to Google Drive has not run in over a day and a half. Is the Mac on, with Google Drive running?"
            : "No backup has been taken since backup tracking began.",
        );
      }
      for (const b of beats.filter((x) => x.name.startsWith("limited:"))) {
        const kind = b.name.slice(8);
        warnings.push(`A rate limit was reached in the last 24 hours: too many ${LIMIT_LABEL[kind] ?? kind}.`);
      }
    }
  } catch (err) {
    console.error("health check: database", err instanceof Error ? err.message : err);
    checks.database = "unreachable";
    checks.database_ms = Date.now() - started;
    warnings.push("Cerebro cannot reach its database.");
    return { status: "down", checks, warnings };
  }
  return { status: warnings.length ? "degraded" : "ok", checks, warnings };
}
