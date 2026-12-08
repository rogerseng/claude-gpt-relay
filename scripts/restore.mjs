// npm run restore -- <backup.json[.gz]> [--schema <name>] [--dry-run] [--force] [--drop]
//
// Puts a Cerebro backup (from /api/v1/export, as saved by scripts/backup.mjs) back into Postgres.
// Works on any Postgres, not only Supabase: set DATABASE_URL (or keep it in .env.local).
//
//   --schema <name>  Restore into this schema instead of "relay". It is created with Cerebro's tables if missing.
//                    Use a throwaway name such as relay_restore_drill to test a backup without touching live data.
//   --dry-run        Check the file and show what would happen. Writes nothing.
//   --force          Allow writing into a schema that already has entries. Rows are matched by id and replaced
//                    with the backup's version; rows that are not in the backup are left alone.
//   --drop           Only with a relay_restore_* schema: delete that schema when the check is done.
//
// After writing, it reads the rows back and checks they match the backup exactly.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import postgres from "postgres";
import { ROOT, readEnvFile } from "./lib.mjs";

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--schema");
const schema = opt("--schema") ?? "relay";
const dryRun = flag("--dry-run");
const force = flag("--force");
const drop = flag("--drop");

function fail(msg) {
  console.error("✗ " + msg);
  process.exit(1);
}

if (!file) fail("Give the backup file: npm run restore -- <backup.json.gz> [--schema relay_restore_drill] [--dry-run]");
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) fail(`"${schema}" is not a safe schema name (lowercase letters, digits, _).`);
if (drop && !schema.startsWith("relay_restore")) fail("--drop only works on a relay_restore_* schema, so live data can never be deleted by it.");

/* ---------- Read and check the file ---------- */

const raw = readFileSync(file);
const backup = JSON.parse((file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8"));
if (backup.format !== "cerebro-backup") fail("This is not a Cerebro backup file.");
if (backup.version !== 1) fail(`This backup is format version ${backup.version}; this script reads version 1.`);
const { tables } = backup;
const sha = createHash("sha256").update(JSON.stringify(tables)).digest("hex");
if (sha !== backup.sha256) fail("The file's checksum does not match: it is damaged or was edited.");
for (const t of ["entries", "receipts", "upkeep_runs"]) {
  if (!Array.isArray(tables[t])) fail(`The file has no ${t} table.`);
  if (tables[t].length !== backup.counts[t]) fail(`The ${t} count does not match the file header.`);
}
console.log(
  `✓ Backup from ${backup.exported_at}: ${tables.entries.length} entries (${backup.counts.entries_active} active), ` +
    `${tables.receipts.length} read receipts, ${tables.upkeep_runs.length} upkeep runs. Checksum OK.`,
);

/* ---------- Connect ---------- */

const url = process.env.DATABASE_URL ?? readEnvFile().DATABASE_URL;
if (!url) fail("Set DATABASE_URL first (or keep it in .env.local).");
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });
const S = `"${schema}"`;

// Cerebro's columns, in table order, without the generated search column.
const COLS = {
  entries: [
    "id", "kind", "area", "title", "body", "tags", "assignee", "handoff_state", "completed_at", "completed_by",
    "completion_note", "stale_since", "author", "surface", "last_actor", "supersedes", "seed_key", "archived_at",
    "archived_by", "archive_reason", "created_at", "updated_at",
  ],
  receipts: ["reader", "assistant", "surface", "last_checked_at", "previous_checked_at", "check_count"],
  upkeep_runs: ["id", "local_date", "ran_at", "trigger", "result"],
};
const KEY = { entries: "id", receipts: "reader", upkeep_runs: "id" };
const ORDER = { entries: "created_at, id", receipts: "reader", upkeep_runs: "id" };

async function schemaExists() {
  const [r] = await sql`select exists (select 1 from information_schema.schemata where schema_name = ${schema}) as ok`;
  return r.ok;
}

async function rowCount(t) {
  const [r] = await sql.unsafe(`select count(*)::int as n from ${S}.${t}`);
  return r.n;
}

/** Same shape as the export, so the two can be compared. */
async function readBack(t) {
  const strip = t === "entries" ? " - 'search'" : "";
  const rows = await sql.unsafe(`select to_jsonb(x)${strip} as row from ${S}.${t} x order by ${ORDER[t]}`);
  return rows.map((r) => r.row);
}

/** Timestamps can come back in a different but equal spelling, so compare them as instants. */
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?([+-]\d{2}:?\d{2}|Z)$/.test(v)) {
    return new Date(v).toISOString();
  }
  return v;
}
const digest = (rows) => createHash("sha256").update(JSON.stringify(canon(rows))).digest("hex");

try {
  const exists = await schemaExists();
  const existing = exists ? await rowCount("entries").catch(() => 0) : 0;
  if (existing > 0 && !force) {
    fail(`${schema}.entries already has ${existing} entries. Restore into a fresh schema (--schema relay_restore_drill), or add --force to replace matching rows.`);
  }
  if (dryRun) {
    console.log(`Dry run: would ${exists ? "write into" : "create"} schema ${schema} and write ${tables.entries.length} entries. Nothing written.`);
    process.exit(0);
  }

  // Create the tables if the schema is new, from Cerebro's own migration, renamed to the target schema.
  if (!exists || (await sql`select to_regclass(${schema + ".entries"}) as t`)[0].t === null) {
    const dir = join(ROOT, "supabase", "migrations");
    let ddl = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    if (schema !== "relay") ddl = ddl.replace(/\brelay\./g, `${schema}.`).replace(/\b(schema|exists) relay\b/g, `$1 ${schema}`);
    if (schema !== "relay" && /\brelay\b/.test(ddl.replace(/--.*$/gm, ""))) fail("Could not rename every table to the target schema; nothing was written.");
    await sql.unsafe(ddl);
    console.log(`✓ Created Cerebro's tables in ${schema}`);
  }

  await sql.begin(async (tx) => {
    for (const t of ["entries", "receipts", "upkeep_runs"]) {
      const cols = COLS[t];
      const list = cols.map((c) => `"${c}"`).join(", ");
      // Entries point at the entry they replace, so links are filled in after every entry exists.
      const pick = cols.map((c) => (t === "entries" && c === "supersedes" ? "null::uuid" : `"${c}"`)).join(", ");
      const set = cols.filter((c) => c !== KEY[t] && !(t === "entries" && c === "supersedes")).map((c) => `"${c}" = excluded."${c}"`).join(", ");
      for (let i = 0; i < tables[t].length; i += 500) {
        const chunk = JSON.stringify(tables[t].slice(i, i + 500));
        await tx.unsafe(
          `insert into ${S}.${t} (${list})
           select ${pick} from jsonb_populate_recordset(null::${S}.${t}, $1::text::jsonb)
           on conflict ("${KEY[t]}") do update set ${set}`,
          [chunk],
        );
      }
    }
    const links = tables.entries.filter((e) => e.supersedes).map((e) => ({ id: e.id, supersedes: e.supersedes }));
    if (links.length) {
      await tx.unsafe(
        `update ${S}.entries e set supersedes = l.supersedes
           from jsonb_to_recordset($1::text::jsonb) as l(id uuid, supersedes uuid)
          where e.id = l.id`,
        [JSON.stringify(links)],
      );
    }
    await tx.unsafe(`select setval(pg_get_serial_sequence('${schema}.upkeep_runs', 'id'), greatest((select max(id) from ${S}.upkeep_runs), 1))`);
  });
  console.log(`✓ Wrote the backup into ${schema}`);

  // Read it back and prove it matches, row for row.
  let ok = true;
  for (const t of ["entries", "receipts", "upkeep_runs"]) {
    const back = await readBack(t);
    const ids = new Set(tables[t].map((r) => String(r[KEY[t]])));
    const mine = back.filter((r) => ids.has(String(r[KEY[t]])));
    const same = mine.length === tables[t].length && digest(mine) === digest(tables[t]);
    const extra = back.length - mine.length;
    console.log(`${same ? "✓" : "✗"} ${t}: ${mine.length} of ${tables[t].length} rows match${extra ? ` (${extra} other rows were already there and were left alone)` : ""}`);
    ok &&= same;
  }
  const [{ n: searchable }] = await sql.unsafe(`select count(*)::int as n from ${S}.entries where search is not null`);
  console.log(`✓ Search index rebuilt for ${searchable} entries`);

  if (drop) {
    await sql.unsafe(`drop schema ${S} cascade`);
    console.log(`✓ Dropped the drill schema ${schema}`);
  }
  if (!ok) fail("The restored rows do not match the backup.");
  console.log("✓ Restore complete and verified.");
} finally {
  await sql.end();
}
