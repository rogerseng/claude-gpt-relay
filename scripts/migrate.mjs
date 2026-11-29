// Applies supabase/migrations/*.sql in order. Handy for local Postgres.
// On Supabase you can paste the file into the SQL Editor instead.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL first.");
  process.exit(1);
}
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase", "migrations");
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
try {
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await sql.unsafe(readFileSync(join(dir, f), "utf8"));
    console.log(`Applied ${f}`);
  }
} finally {
  await sql.end();
}
