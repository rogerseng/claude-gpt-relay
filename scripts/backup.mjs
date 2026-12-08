// Nightly Cerebro backup. Downloads everything from /api/v1/export, checks it, and saves it gzipped to a folder
// (Google Drive by default, so a copy lives off this Mac and off Supabase). Keeps the 30 newest backups plus the
// newest one of each month for two years.
//
// Self-contained on purpose: `npm run backup:install` copies this file out of the repo and runs it from launchd.
// Settings come from the environment or ~/.config/relay/env:
//   RELAY_URL               Cerebro's address
//   RELAY_BACKUP_TOKEN      the backup token (npm run backup:install writes it)
//   CEREBRO_BACKUP_DIR      where to save (default: ~/Google Drive/My Drive/Cerebro Backups)
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

function readConf() {
  const p = join(homedir(), ".config", "relay", "env");
  const out = {};
  if (!existsSync(p)) return out;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

const conf = { ...readConf(), ...process.env };
const base = (conf.RELAY_URL ?? "").replace(/\/+$/, "");
const token = conf.RELAY_BACKUP_TOKEN;
const dir = conf.CEREBRO_BACKUP_DIR ?? join(homedir(), "Google Drive", "My Drive", "Cerebro Backups");
const KEEP_DAILY = 30;
const KEEP_MONTHLY = 24;

function notify(msg) {
  try {
    execFileSync("osascript", ["-e", `display notification ${JSON.stringify(msg)} with title "Cerebro backup failed"`]);
  } catch {}
}

function fail(msg) {
  console.error(`${new Date().toISOString()} ✗ ${msg}`);
  notify(msg);
  process.exit(1);
}

if (!base || !token) fail("RELAY_URL or RELAY_BACKUP_TOKEN is missing. Run npm run backup:install in the Cerebro repo.");

async function download() {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${base}/api/v1/export`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(90000),
      });
      if (res.status === 401) fail("Cerebro refused the backup token (401). Run npm run backup:install again.");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      last = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 20000));
    }
  }
  fail(`Could not download the backup: ${last instanceof Error ? last.message : last}`);
}

function check(buf) {
  const b = JSON.parse(buf.toString("utf8"));
  if (b.format !== "cerebro-backup") throw new Error("not a Cerebro backup");
  const sha = createHash("sha256").update(JSON.stringify(b.tables)).digest("hex");
  if (sha !== b.sha256) throw new Error("checksum mismatch");
  for (const t of ["entries", "receipts", "upkeep_runs"]) {
    if (!Array.isArray(b.tables[t]) || b.tables[t].length !== b.counts[t]) throw new Error(`${t} count mismatch`);
  }
  if (b.tables.entries.length === 0) throw new Error("the backup has no entries");
  return b;
}

const raw = await download();
let backup;
try {
  backup = check(raw);
} catch (err) {
  fail(`The download is not a good backup: ${err.message}`);
}

if (!existsSync(join(dir, ".."))) fail(`The backup folder's parent is missing: ${join(dir, "..")}. Is Google Drive running?`);
mkdirSync(dir, { recursive: true });
const stamp = backup.exported_at.replace(/[:]/g, "").replace(/\.\d+Z$/, "Z"); // 2026-12-08T101500Z
const name = `cerebro-${stamp}.json.gz`;
const gz = gzipSync(raw, { level: 9 });
const tmp = join(dir, `.${name}.partial`);
writeFileSync(tmp, gz);
try {
  check(gunzipSync(readFileSync(tmp))); // what landed on disk reads back as a good backup
} catch (err) {
  unlinkSync(tmp);
  fail(`The saved file did not read back: ${err.message}`);
}
renameSync(tmp, join(dir, name));

// Retention: the 30 newest, plus the newest of each of the last 24 months. Only touches cerebro-*.json.gz files.
const files = readdirSync(dir).filter((f) => /^cerebro-\d{4}-\d{2}-\d{2}T\d{6}Z\.json\.gz$/.test(f)).sort().reverse();
const keep = new Set(files.slice(0, KEEP_DAILY));
const months = new Set();
for (const f of files) {
  const m = f.slice(8, 15);
  if (!months.has(m) && months.size < KEEP_MONTHLY) {
    months.add(m);
    keep.add(f);
  }
}
let removed = 0;
for (const f of files) {
  if (!keep.has(f)) {
    unlinkSync(join(dir, f));
    removed++;
  }
}

writeFileSync(
  join(dir, "LATEST.txt"),
  `Latest Cerebro backup: ${name}\nTaken: ${backup.exported_at}\nEntries: ${backup.counts.entries} (${backup.counts.entries_active} active)\n` +
    `Restore: in the Cerebro repo, npm run restore -- "<this folder>/${name}" --schema relay_restore_drill --drop\n`,
);
console.log(
  `${new Date().toISOString()} ✓ Saved ${name} (${(gz.length / 1024).toFixed(0)} KB, ${backup.counts.entries} entries). ` +
    `${keep.size} backups kept${removed ? `, ${removed} old ones removed` : ""}.`,
);
