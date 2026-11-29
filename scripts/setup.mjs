// npm run setup
//
// One command for everything that doesn't need a browser:
//   1. connects to your Supabase database and creates Relay's tables
//   2. generates your four secrets (or keeps the ones you already have)
//   3. saves everything to .env.local
//   4. writes relay-connect.md: every URL, token and command for Vercel,
//      the Claude app, Claude Code and ChatGPT, filled in and ready to paste
//   5. loads seed/roger.json if you've filled it in
//
// Safe to run again. It never replaces secrets that already exist.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import postgres from "postgres";
import { DEFAULT_PUBLIC_URL, ENV_FILE, ROOT, cleanUrl, migrationFiles, newSecrets, readEnvFile, writePrivate } from "./lib.mjs";

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q, def) => {
  if (!process.stdin.isTTY) return def ?? "";
  const a = (await rl.question(def ? `${q} [${def}]: ` : `${q}: `)).trim();
  return a || def || "";
};
const say = (s = "") => console.log(s);
const fail = (s) => {
  console.error(`\n✗ ${s}\n`);
  rl.close();
  process.exit(1);
};

say("\nClaude GPT Relay setup\n");

const existing = readEnvFile();
const env = { ...existing };

/* ---------- 1. Database ---------- */

let dbUrl = process.env.DATABASE_URL || existing.DATABASE_URL || "";
if (!dbUrl) {
  say("Paste your Supabase Transaction pooler connection string.");
  say("(Supabase project > Connect > Transaction pooler. It has :6543 in it. Put your database password in place of [YOUR-PASSWORD].)");
  dbUrl = await ask("DATABASE_URL");
}
dbUrl = dbUrl.trim();
if (!dbUrl) fail("A DATABASE_URL is needed.");
if (dbUrl.includes("[YOUR-PASSWORD]")) fail("Replace [YOUR-PASSWORD] in the connection string with your database password, then run this again.");
if (/supabase\.com/.test(dbUrl) && !/sslmode=/.test(dbUrl)) {
  dbUrl += (dbUrl.includes("?") ? "&" : "?") + "sslmode=require";
  say("Added ?sslmode=require to the end.");
}
if (/pooler\.supabase\.com:5432/.test(dbUrl)) {
  say("Note: that's the Session pooler (port 5432). The Transaction pooler (port 6543) is the one that suits Vercel. Continuing anyway.");
}
env.DATABASE_URL = dbUrl;

say("\nConnecting to the database…");
const sql = postgres(dbUrl, { prepare: false, max: 1, connect_timeout: 15, onnotice: () => {} });
try {
  await sql`select 1`;
  for (const m of migrationFiles()) {
    await sql.unsafe(m.sql);
    say(`✓ Applied ${m.name}`);
  }
  const [{ ok }] = await sql`select to_regclass('relay.entries') is not null as ok`;
  if (!ok) fail("The tables weren't created. Try pasting supabase/migrations/0001_relay.sql into the Supabase SQL Editor instead.");
  const [{ n }] = await sql`select count(*)::int as n from relay.entries`;
  say(`✓ Database ready (${n} entr${n === 1 ? "y" : "ies"} so far)`);
} catch (err) {
  const msg = err?.message ?? String(err);
  let hint = "";
  if (/password authentication failed/i.test(msg)) hint = " The database password in the string is wrong.";
  else if (/ENOTFOUND|getaddrinfo/i.test(msg)) hint = " The host name is wrong, or you're offline.";
  else if (/Tenant or user not found/i.test(msg)) hint = " The user part should look like postgres.yourprojectref.";
  fail(`Couldn't connect: ${msg}.${hint}`);
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}

/* ---------- 2. Secrets ---------- */

const fresh = newSecrets();
const created = [];
for (const k of Object.keys(fresh)) {
  if (!env[k]) {
    env[k] = fresh[k];
    created.push(k);
  }
}
say(created.length ? `✓ Generated ${created.join(", ")}` : "✓ Kept your existing secrets");

/* ---------- 3. Address ---------- */

env.RELAY_TIMEZONE = env.RELAY_TIMEZONE || "America/Denver";
env.RELAY_PUBLIC_URL = cleanUrl(process.env.RELAY_PUBLIC_URL || (await ask("\nRelay's web address", env.RELAY_PUBLIC_URL || DEFAULT_PUBLIC_URL)));
const URL_ = env.RELAY_PUBLIC_URL;

const order = [
  "DATABASE_URL",
  "RELAY_CLAUDE_TOKEN",
  "RELAY_CHATGPT_TOKEN",
  "RELAY_DASHBOARD_PASSWORD",
  "CRON_SECRET",
  "RELAY_TIMEZONE",
  "RELAY_PUBLIC_URL",
];
const extra = Object.keys(env).filter((k) => !order.includes(k));
const envText = [...order, ...extra].filter((k) => env[k]).map((k) => `${k}=${env[k]}`).join("\n") + "\n";
writePrivate(ENV_FILE, envText);
say(`✓ Saved .env.local`);

/* ---------- 4. Connection sheet ---------- */

const vercelBlock = order.filter((k) => env[k]).map((k) => `${k}=${env[k]}`).join("\n");
const sheet = `# Relay connection sheet

Everything below is filled in for ${URL_}.
This file holds your secrets. Save the values in your password manager, then delete this file
(\`npm run setup\` can write it again any time from .env.local). It is in .gitignore.

## Your secrets

| Name | Value |
|---|---|
| Dashboard password | \`${env.RELAY_DASHBOARD_PASSWORD}\` |
| RELAY_CLAUDE_TOKEN | \`${env.RELAY_CLAUDE_TOKEN}\` |
| RELAY_CHATGPT_TOKEN | \`${env.RELAY_CHATGPT_TOKEN}\` |
| CRON_SECRET | \`${env.CRON_SECRET}\` |

## 1. Vercel environment variables

In Vercel: Project > Settings > Environment Variables. Click into the first Key box and paste this whole
block; Vercel splits it into separate variables. Apply to Production (and Preview if you like), then redeploy.

\`\`\`
${vercelBlock}
\`\`\`

## 2. Your domain

In Vercel: Project > Settings > Domains > Add, and enter \`${new URL(URL_).host}\`.
Vercel shows a DNS record to add where ${new URL(URL_).host.split(".").slice(1).join(".")}'s DNS is managed (usually a CNAME named
\`${new URL(URL_).host.split(".")[0]}\`). Add exactly what Vercel shows. It usually goes live within minutes.

Check: ${URL_}/api/health should show "ok": true.
Dashboard: ${URL_}

## 3. Claude app connector

Settings > Connectors > Add custom connector. Name \`Relay\`, URL:

\`\`\`
${URL_}/mcp/${env.RELAY_CLAUDE_TOKEN}
\`\`\`

Then set every Relay tool to Always allow. Profile text: integrations/claude/standing-instructions.md, step 4.

## 4. Claude Code

On your computer, in this folder:

\`\`\`bash
npm run connect:claude-code
\`\`\`

That adds the MCP server, the session start hook, the settings and the CLAUDE.md section in one go.

## 5. Jarvis (ChatGPT)

Custom GPTs are being retired, so Jarvis is a ChatGPT plugin plus a project. Follow integrations/chatgpt/jarvis-setup.md, using:

- Plugin: Plugins > Add > Add custom MCP server, name \`Jarvis Relay\`, No authentication, Server URL:

\`\`\`
${URL_}/mcp/${env.RELAY_CHATGPT_TOKEN}
\`\`\`

- Project instructions: integrations/chatgpt/jarvis-project-instructions.md
`;
const sheetPath = join(ROOT, "relay-connect.md");
writePrivate(sheetPath, sheet);
say(`✓ Wrote relay-connect.md (every URL, token and command, filled in)`);

/* ---------- 5. Seed ---------- */

const seedFile = join(ROOT, "seed", "roger.json");
if (existsSync(seedFile)) {
  const yes = (await ask("\nLoad your starter memory from seed/roger.json now? (y/n)", "y")).toLowerCase().startsWith("y");
  if (yes) spawnSync(process.execPath, [join(ROOT, "scripts", "seed.mjs")], { stdio: "inherit", env: { ...process.env, DATABASE_URL: dbUrl } });
} else {
  say("\nTip: copy seed/roger.example.json to seed/roger.json, fill it in, and run npm run setup again to load your starter memory.");
}

rl.close();
say(`
Done. Next:
  1. Open relay-connect.md and save the secrets in your password manager.
  2. Deploy on Vercel and paste the environment variables (section 1 of that file).
  3. Add ${new URL(URL_).host} as the domain (section 2).
  4. Connect the Claude app, Claude Code and ChatGPT (sections 3 to 5).
`);
