// Loads seed/roger.json into Relay. Safe to run more than once: each entry has a
// key, and running again updates that entry instead of adding a copy.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2] ?? join(root, "seed", "roger.json");
const KINDS = ["decision", "fact", "preference", "status", "handoff", "note"];
const ASSIGNEES = ["claude", "chatgpt", "roger", "any"];

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL first, e.g. DATABASE_URL="postgresql://..." npm run seed');
  process.exit(1);
}
if (!existsSync(file)) {
  console.error(`No ${file}.\nCopy seed/roger.example.json to seed/roger.json, fill it in, and run this again.`);
  process.exit(1);
}

const area = (s) =>
  (s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "general";

const data = JSON.parse(readFileSync(file, "utf8"));
const entries = Array.isArray(data) ? data : data.entries;
if (!Array.isArray(entries)) {
  console.error('Expected {"entries": [...]} in the seed file.');
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1, onnotice: () => {} });
let saved = 0;
let skipped = 0;
const keys = new Set();
try {
  for (const e of entries) {
    const label = e.key ?? e.title ?? "(no key)";
    if (!e.key || !e.title || !KINDS.includes(e.kind)) {
      console.warn(`Skipping ${label}: every entry needs key, kind (${KINDS.join(", ")}) and title.`);
      skipped++;
      continue;
    }
    if (keys.has(e.key)) {
      console.warn(`Skipping ${label}: the key is used twice in the file.`);
      skipped++;
      continue;
    }
    keys.add(e.key);
    if (`${e.title}\n${e.body ?? ""}`.includes("[EDIT")) {
      console.warn(`Skipping ${label}: it still has [EDIT] placeholders.`);
      skipped++;
      continue;
    }
    const assignee = e.kind === "handoff" ? (ASSIGNEES.includes(e.assignee) ? e.assignee : "any") : null;
    await sql`
      insert into relay.entries (kind, area, title, body, tags, assignee, handoff_state, author, surface, last_actor, seed_key)
      values (${e.kind}, ${area(e.area)}, ${String(e.title).trim().slice(0, 200)}, ${String(e.body ?? "").trim()},
              ${sql.array((e.tags ?? []).map(area))}, ${assignee}, ${assignee ? "open" : null},
              'roger', 'seed', 'roger:seed', ${"seed:" + e.key})
      on conflict (seed_key) do update set
        kind = excluded.kind, area = excluded.area, title = excluded.title, body = excluded.body, tags = excluded.tags,
        assignee = excluded.assignee,
        handoff_state = case when excluded.kind = 'handoff' then coalesce(relay.entries.handoff_state, 'open') else null end,
        archived_at = null, archived_by = null, archive_reason = null,
        last_actor = 'roger:seed',
        updated_at = case when (relay.entries.kind, relay.entries.area, relay.entries.title, relay.entries.body)
          is distinct from (excluded.kind, excluded.area, excluded.title, excluded.body) then now() else relay.entries.updated_at end`;
    saved++;
  }
  console.log(`Seeded ${saved} entr${saved === 1 ? "y" : "ies"}${skipped ? `, skipped ${skipped}` : ""}.`);
} finally {
  await sql.end();
}
