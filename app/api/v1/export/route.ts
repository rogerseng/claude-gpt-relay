import { createHash } from "node:crypto";
import { isBackupRequest } from "@/lib/auth";
import { db, withTimeout } from "@/lib/db";
import { json } from "@/lib/http";
import { badTokenResponse, beat } from "@/lib/limits";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Bump when the shape of a backup file changes. scripts/restore.mjs reads this. */
const FORMAT_VERSION = 1;

type Row = Record<string, unknown>;

/**
 * Everything Cerebro holds, archived entries included, as one JSON file: the nightly backup downloads this.
 * Read in one read-only snapshot so the three tables agree with each other. Needs the backup token.
 */
export async function GET(req: Request) {
  if (!isBackupRequest(req)) return badTokenResponse(req, () => json({ ok: false, error: "unauthorized" }, 401));
  const sql = db();
  try {
    const [entries, receipts, upkeep] = await withTimeout(
      sql.begin("isolation level repeatable read read only", async (tx) => [
        // The search column is generated from the others, so it is left out and rebuilt on restore.
        await tx<Array<{ row: Row }>>`select to_jsonb(e) - 'search' as row from relay.entries e order by created_at, id`,
        await tx<Array<{ row: Row }>>`select to_jsonb(r) as row from relay.receipts r order by reader`,
        await tx<Array<{ row: Row }>>`select to_jsonb(u) as row from relay.upkeep_runs u order by id`,
      ]),
      45000,
    );
    const tables = {
      entries: entries.map((r) => r.row),
      receipts: receipts.map((r) => r.row),
      upkeep_runs: upkeep.map((r) => r.row),
    };
    const sha256 = createHash("sha256").update(JSON.stringify(tables)).digest("hex");
    await beat("export", { entries: tables.entries.length });
    return json({
      format: "cerebro-backup",
      version: FORMAT_VERSION,
      exported_at: new Date().toISOString(),
      schema: "relay",
      migrations: ["0001_relay.sql"],
      counts: {
        entries: tables.entries.length,
        entries_active: tables.entries.filter((e) => e.archived_at == null).length,
        receipts: tables.receipts.length,
        upkeep_runs: tables.upkeep_runs.length,
      },
      sha256,
      tables,
    });
  } catch (err) {
    console.error("export failed:", err instanceof Error ? err.message : err);
    return json({ ok: false, error: "unavailable", message: "Cerebro could not read its database just now. Try again in a minute." }, 503);
  }
}
