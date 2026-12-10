# Cerebro

> Cerebro was called Relay until Dec 3, 2026. Everything technical kept the old name on purpose so no client breaks: the MCP URL, the relay_* tool names, the `relay` database schema, the RELAY_* settings (CEREBRO_* also works), the relay-briefing.sh hook and the Mac bundle id com.rogerseng.Relay.

*by Sengbot*

One shared memory for Claude and ChatGPT, so they stay up to date with each other without you copying anything between them.

```
 Claude app ─┐                                   ┌─ ChatGPT (Jarvis GPT)
 Claude Code ┼── MCP ──►  Cerebro on Vercel  ◄── Actions ──┘
             │            + Supabase Postgres
             └─ hook ──►  (briefing at every session start)
                          + nightly upkeep + your dashboard
```

Each assistant does two things:

1. **Reads a briefing** at the start of a conversation: handoffs assigned to it, everything the other assistant (or you) saved since its last check, the current status of each project, and your standing preferences.
2. **Saves as it goes**, on its own: decisions, status changes, durable facts, preferences, and handoffs for the other assistant.

Each assistant keeps its own read receipt, so a briefing only shows what's new to that assistant. Claude Code and the Claude app keep separate receipts too.

## What runs on its own

| Piece | What happens | How automatic |
|---|---|---|
| Claude Code | Session start hook pulls the briefing into context | Fully automatic, every session |
| Claude app | Cerebro connector tells Claude to check in at the start of work chats and save as it goes | Automatic once the tools are set to Always allow |
| ChatGPT | The Jarvis GPT calls getBriefing before its first reply and saves as it goes | Automatic inside Jarvis chats (regular ChatGPT chats don't have Cerebro) |
| Nightly upkeep | Archives finished handoffs after 30 days, removes exact duplicates, trims old status history, flags stale handoffs | Runs every night at 2 AM Mountain |
| Dashboard | See everything both assistants saved, add notes for both, mark handoffs done, archive mistakes | Whenever you open it |

The one thing no tool can force is an assistant deciding something is worth saving. The instructions push hard on that, and if one ever misses something, just say "save that to Relay."

## Setup (about 30 minutes)

### 1. Database (Supabase)

1. Create a new Supabase project (the free plan is fine). Save the database password it gives you.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_relay.sql`, and click **Run**.
3. Click **Connect** at the top of the project and copy the **Transaction pooler** connection string (port 6543). Put your database password in it and add `?sslmode=require` to the end. That's your `DATABASE_URL`. (`npm run setup` in the next step adds `?sslmode=require` for you if you forget.)

### 2. Database tables, secrets and your connection sheet

On your computer, in this folder (you need Node.js 20 or newer):

```bash
npm install
npm run setup
```

Paste your `DATABASE_URL` when it asks, and press Enter to accept `https://relay.sengbot.com` as Cerebro's address (or type a different one). The setup:

- creates Cerebro's tables in Supabase (so you can skip the SQL Editor step above if you like)
- generates `RELAY_CLAUDE_TOKEN`, `RELAY_CHATGPT_TOKEN`, `RELAY_DASHBOARD_PASSWORD` and `CRON_SECRET`
- saves everything to `.env.local`
- writes `relay-connect.md`: every URL, token and command for the steps below, already filled in

Save the four secrets in your password manager, then you can delete `relay-connect.md` (running `npm run setup` again rewrites it and never changes existing secrets). Both files are in `.gitignore`.

Prefer to do it by hand? `npm run secrets` just prints four new secrets.

### 3. Deploy (Vercel)

1. Make sure the GitHub repo is **private**.
2. In Vercel, **Add New > Project** and import the repo. Next.js is detected automatically.
3. Under **Environment Variables**, paste the block from section 1 of `relay-connect.md` into the first Key box. Vercel splits it into separate variables (`DATABASE_URL`, the four secrets, `RELAY_TIMEZONE=America/Denver` and `RELAY_PUBLIC_URL`).
4. Deploy.
5. Add your domain: **Settings > Domains > Add** and enter `relay.sengbot.com`. Vercel shows a DNS record (usually a CNAME named `relay`). Add exactly that where sengbot.com's DNS is managed. It usually goes live within minutes, and Vercel sets up HTTPS on its own.
6. Run `supabase/migrations/0002_limits.sql` the same way, then open `https://relay.sengbot.com/api/health`. It should say `"status": "ok"`.
7. Open `https://relay.sengbot.com` and sign in with your dashboard password.

Until the domain is live you can use the `*.vercel.app` address Vercel gives you; just come back and use `relay.sengbot.com` when connecting the assistants, so you don't have to reconnect them later.

The nightly job in `vercel.json` is picked up automatically. Vercel sends `CRON_SECRET` with each run. Vercel cron runs on UTC, so `vercel.json` schedules it at 08:00 and 09:00 UTC and only the run that lands on 2 AM Mountain does the work. That keeps it at 2 AM through daylight saving changes.

Vercel's free Hobby plan is meant for personal, non-commercial projects. Cerebro supports your business, so put it on your Pro team if you already have one for your other apps.

### 4. Starter memory (recommended)

`seed/roger.json` holds your standing preferences, rate cards, posting cadence and the ChatGPT/Claude split, so both assistants know them from day one. Start from the template:

```bash
cp seed/roger.example.json seed/roger.json
```

Fill in every `[EDIT]` part (entries that still have one are skipped), delete anything you don't want, then:

```bash
DATABASE_URL="your connection string" npm run seed
```

It's safe to run twice: each entry has a key, and running again updates it instead of adding a copy. `seed/roger.json` is in `.gitignore`, so your rates never get pushed to GitHub.

### 5. Connect the Claude app

Follow `integrations/claude/standing-instructions.md`. Short version: Settings > Connectors > Add custom connector, URL `https://relay.sengbot.com/mcp/YOUR_RELAY_CLAUDE_TOKEN`, then choose Always allow for the Cerebro tools.

### 6. Connect Claude Code

On the computer where you use Claude Code, in this folder (with the `.env.local` from step 2):

```bash
npm run connect:claude-code
```

That adds the relay MCP server, installs the session start hook and its config (`~/.config/relay/env`), merges the hook and tool permissions into `~/.claude/settings.json` (keeping a backup as `settings.json.before-relay`), and adds the Cerebro section to `~/.claude/CLAUDE.md`. It's safe to run again. Start a new Claude Code session: the briefing shows up on its own.

<details>
<summary>Doing it by hand instead</summary>

```bash
claude mcp add --transport http --scope user relay "https://relay.sengbot.com/mcp/YOUR_RELAY_CLAUDE_TOKEN?surface=code"
mkdir -p ~/.claude/hooks ~/.config/relay
cp integrations/claude-code/relay-briefing.sh ~/.claude/hooks/
chmod +x ~/.claude/hooks/relay-briefing.sh
printf 'RELAY_URL=https://relay.sengbot.com\nRELAY_CLAUDE_TOKEN=YOUR_RELAY_CLAUDE_TOKEN\n' > ~/.config/relay/env
chmod 600 ~/.config/relay/env
```

Then merge `integrations/claude-code/settings.snippet.json` into `~/.claude/settings.json`, and add `integrations/claude-code/CLAUDE.snippet.md` to `~/.claude/CLAUDE.md`.

</details>

### 7. Connect ChatGPT (Jarvis)

OpenAI is retiring custom GPTs (December 11, 2026), so Jarvis is a ChatGPT **plugin** that connects to Cerebro's MCP endpoint with the ChatGPT token, plus a ChatGPT **project** named Jarvis that holds his instructions. Follow `integrations/chatgpt/jarvis-setup.md`.

Use the Jarvis project for your business, planning and script chats. The REST actions and OpenAPI schema still work if you ever want them.

### 8. Try it

1. In Jarvis: "We're moving the Makado beta to January. Have Claude update the launch checklist."
2. In Claude Code: start a session. The briefing shows the decision and the handoff.
3. Finish the work, and Claude marks the handoff done. Jarvis sees that in its next briefing.

## Rate limits and monitoring

**Limits** (kept in Postgres, `supabase/migrations/0002_limits.sql`, so they hold across serverless instances; every check fails open, so a limiter problem never takes Cerebro down):

- Dashboard password: 10 tries per address per 15 minutes, and 60 an hour overall (only tries the per-address limit let through count). Past that the login page says to wait.
- Wrong tokens (MCP, REST, widget, export): 30 per address per 10 minutes, then `429`. A valid token is never blocked, so GPT keeps working even though ChatGPT shares addresses with other users.
- Writes (save, complete, archive, reopen, restore): 400 an hour for each assistant, to stop a runaway loop. The busiest real hour so far had 52. Roger and upkeep are never limited.
- Addresses are stored hashed, never raw.

**Health.** `GET /api/health` (no token) returns `status`: `ok`, `degraded` (works, with plain `warnings`) or `down` (HTTP 503). It warns when nightly upkeep hasn't run in 30 hours, the backup hasn't run in 36 hours, or a rate limit was reached in the last 24 hours. It shows no secrets or raw database errors; those go to the Vercel log. The same warnings appear at the top of every briefing under "Cerebro health: tell Roger", so Claude and GPT bring them up.

**Uptime.** `.github/workflows/uptime.yml` checks health every 30 minutes from GitHub, free because the repo is public. A failed run makes GitHub email Roger: every run while Cerebro is down, and once a day (8 AM Mountain) while it has warnings. Run it by hand from the Actions tab. GitHub pauses scheduled workflows after 60 days without a commit; re-enable it there if that happens. To clear a test lockout: `delete from relay.rate_limits where bucket like 'login:%'`.

## Backups and restore

Cerebro backs itself up every night, off Supabase and off Vercel, so its memory never depends on one vendor.

- **Export.** `GET /api/v1/export` returns everything (archived entries, read receipts and upkeep runs included) as one versioned JSON file, read in a single snapshot, with counts and a SHA-256 checksum. It needs the backup token: `RELAY_BACKUP_TOKEN` if set, otherwise one derived from the dashboard password (like the widget token). The Claude and GPT tokens can't use it, and it is not in the GPT action schema.
- **Nightly copy.** `npm run backup:install` sets it up on the Mac: it saves the token in `~/.config/relay/env`, copies `scripts/backup.mjs` to `~/Library/Application Support/Cerebro/`, and adds a launchd job (`com.cerebro.backup`) that runs at 3:30 AM, or on wake if the Mac was asleep. Each run downloads the export, checks the checksum and counts, writes `cerebro-<time>.json.gz` to `~/Google Drive/My Drive/Cerebro Backups`, reads the saved file back, and keeps the 30 newest backups plus the newest one of each month for two years. `LATEST.txt` in that folder names the newest file. A failure shows a Mac notification; the log is `~/Library/Logs/cerebro-backup.log`. Run one now with `launchctl kickstart gui/$(id -u)/com.cerebro.backup`. The first run needs macOS permission for Node to use the Google Drive folder. Remove it with `npm run backup:install -- --remove`.
- **Restore.** `npm run restore -- <backup.json.gz> [--schema <name>] [--dry-run] [--force] [--drop]` writes a backup into any Postgres (`DATABASE_URL`, or `.env.local`). Into a new database it creates Cerebro's tables first. It refuses to write into a schema that already has entries unless you add `--force` (then rows are matched by id and replaced; others are left alone). After writing, it reads every row back and checks it matches the backup exactly.
- **Restore drill.** Test any backup without touching live data: `npm run restore -- <file> --schema relay_restore_drill --drop`. It restores into a throwaway schema in the same database, verifies every row, and deletes the schema. `--drop` only works on `relay_restore_*` schemas. First drill, Dec 8, 2026: 1,006 entries, 3 receipts and 9 upkeep runs restored and matched in under 2 seconds.
- **To move Cerebro to another host:** create a Postgres database, run `npm run restore -- <latest backup>` against it, point `DATABASE_URL` at it, and redeploy.

Backups hold everything in Cerebro, including the church (ward clerk) area, so keep the Drive folder private.

## Security

- Each assistant has its own token, so Cerebro always knows who saved what, and you can revoke one without touching the other. To rotate one, delete it from `.env.local`, run `npm run setup` to make a new one, update the variable in Vercel, redeploy, and update the connector, the GPT, or Claude Code (`npm run connect:claude-code`).
- The Claude connector URL contains the token. Treat the whole URL like a password.
- Tables live in a private `relay` schema with row level security on, so Supabase's public API can't reach them.
- Cerebro tells both assistants never to save passwords, keys, or card, bank or government ID numbers, and refuses saves that look like they contain one.
- The dashboard uses a signed, HTTP only session cookie that lasts a year. Changing `RELAY_DASHBOARD_PASSWORD` signs out every browser.

## Reference

**MCP tools (Claude):** `relay_briefing`, `relay_save`, `relay_search`, `relay_get`, `relay_complete_handoff`, `relay_archive`

**REST actions (ChatGPT):** all take `Authorization: Bearer <token>`

| Method | Path | Action |
|---|---|---|
| GET | `/api/v1/briefing` | getBriefing (`?peek=true`, `?format=text`, `?surface=name`) |
| POST | `/api/v1/entries` | saveEntry |
| GET | `/api/v1/entries/search` | searchEntries |
| GET | `/api/v1/entries/{id}` | getEntry |
| POST | `/api/v1/entries/{id}/archive` | archiveEntry |
| POST | `/api/v1/handoffs/{id}/complete` | completeHandoff |

Also: `GET /api/health` (no token), `GET /api/v1/openapi.json` (no token), and `GET /api/cron/upkeep` (`Authorization: Bearer CRON_SECRET`, add `?force=1` to run it now).

**Entry kinds:** decision, fact, preference, status, handoff (with an assignee: claude, chatgpt, roger or any), note. IDs can be shortened to their first 8 characters anywhere.

**Areas** are lowercase slugs like `makado`, `brand-deals`, `youtube`, `warmread`. Briefings list the known areas so both assistants reuse the same names.

**Surfaces** give each place an assistant runs its own read receipt. The Claude token defaults to `app`, the ChatGPT token to `jarvis`, and Claude Code uses `?surface=code`.

**Private areas:** Roger's church work (area `ward-clerk`) is kept out of both assistants' briefings, the Mac widget and app, and any search that doesn't name the area. Nothing is moved or deleted: it is still in the database, the dashboard, exports and backups, `relay_get` still opens an entry by ID, and searching with `area` set to `ward-clerk` finds it. Briefings end with one line naming the private areas and how many open handoffs wait there, so church work is never silently lost. The list is the setting `RELAY_PRIVATE_AREAS` (comma-separated area names; default `ward-clerk`; `none` turns it off; `general` can't be private). Change it in Vercel and redeploy.

**Optional environment variables:** `RELAY_PRIVATE_AREAS` (see above), `RELAY_UPKEEP_HOUR` (local hour for upkeep, default 2; change the `vercel.json` schedules to match) and `RELAY_PUBLIC_URL` (Cerebro's public address, `https://relay.sengbot.com`; used in the OpenAPI schema and by the setup scripts).

**Makado (read only, optional):**

| Variable | What it does |
|---|---|
| `MAKADO_TOKEN` | A read-only key from Makado, Settings, Connections. Without it the `makado_*` lookups say Makado isn't connected. |
| `MAKADO_MCP_URL` | Makado's MCP endpoint. Default `https://makado.app/api/mcp`. |
| `MAKADO_HIDE_WORKSPACES` | Workspaces to leave out, matched by words in the name, comma-separated. Default `demo`; `none` shows them all. |
| `MAKADO_IN_BRIEFING` | `1` adds a live "Makado: coming up" list for the next 7 days to every briefing. It gives up after 3 seconds and says so. |

Makado lookups are retried once after a dropped request or a Makado server error, when time allows. Nothing Makado returns is stored.

**When the database is slow:** every read has a 10 second limit and is retried once after a dropped connection; every write has a 12 second limit and is never retried, because a retry could save twice. A write that times out says it may or may not have gone through, so search before saving again.

**Briefings and read receipts:** a briefing marks things as seen last. With request cancellation on for the briefing route (`supportsCancellation` in `vercel.json`), a briefing the caller gave up on (the Claude Code hook stops after 8 seconds) is stopped before it marks anything seen. If the receipt can't be written, the briefing is still returned and the items show again next time. Because the receipt is per surface, not per session, a briefing also lists, as title lines, what others saved in the 12 hours before the last check, under "Earlier, possibly already seen".

## Local development

```bash
cp .env.example .env.local   # fill in values; a local Postgres works too
DATABASE_URL=... npm run migrate   # applies supabase/migrations to a local database
npm run dev
```

`scripts/e2e-test.mjs` runs 44 checks against a running server (MCP with the official SDK client, every REST action, the Claude Code hook, cron, OpenAPI and the dashboard):

```bash
npm run build && npm start
RELAY_URL=http://localhost:3000 RELAY_CLAUDE_TOKEN=... RELAY_CHATGPT_TOKEN=... CRON_SECRET=... RELAY_DASHBOARD_PASSWORD=... npm run test:e2e
```

Run it against an empty database. It creates test entries.

## Tests and CI

Every push and pull request runs `.github/workflows/ci.yml` on GitHub (free, because the repo is public). It uses no secrets and never touches the real database. It has two jobs:

- **Typecheck, unit tests and build:** `npm run typecheck`, `npm test` and `npm run build`. The unit tests (`tests/unit`, using vitest) cover:
  - Secret detection: keys, tokens, passwords, card numbers with the Luhn check, SSNs and bank numbers, plus ordinary text that must pass.
  - The `RELAY_`/`CEREBRO_` settings fallback.
  - Assistant tokens, the widget and backup tokens, and dashboard sessions (tampered, expired, or invalid after a password change).
  - The database timeout and retry rules: reads retry once, writes never retry, and `inOrder` really runs one query at a time.
  - HTTP error handling, so unexpected errors never leak details.
  - Entry helpers.
- **Database tests:** `npm run test:db` runs against a fresh Postgres 17 container. It applies every migration twice to prove they're safe to re-run. Then it runs the real code for:
  - Saving, duplicate detection, supersedes, secret refusal, handoff complete and reopen, archive and restore, search, and ID prefixes.
  - The per-assistant write limit and its health warning.
  - Rate-limit windows and the health check.

To run the database tests locally, point `TEST_DATABASE_URL` at an empty local Postgres. The tests wipe its `relay` schema, and they refuse any host other than localhost or the CI service:

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

`npm test` runs only the unit tests and needs nothing set up. A red CI run on the production branch doesn't stop Vercel from deploying, so check the Actions tab after pushing.
