# Claude GPT Relay

*by Sengbot*

One shared memory for Claude and ChatGPT, so they stay up to date with each other without you copying anything between them.

```
 Claude app ─┐                                   ┌─ ChatGPT (Morgan GPT)
 Claude Code ┼── MCP ──►  Relay on Vercel  ◄── Actions ──┘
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
| Claude app | Relay connector tells Claude to check in at the start of work chats and save as it goes | Automatic once the tools are set to Always allow |
| ChatGPT | The Morgan GPT calls getBriefing before its first reply and saves as it goes | Automatic inside Morgan chats (regular ChatGPT chats don't have Relay) |
| Nightly upkeep | Archives finished handoffs after 30 days, removes exact duplicates, trims old status history, flags stale handoffs | Runs every night at 2 AM Mountain |
| Dashboard | See everything both assistants saved, add notes for both, mark handoffs done, archive mistakes | Whenever you open it |

The one thing no tool can force is an assistant deciding something is worth saving. The instructions push hard on that, and if one ever misses something, just say "save that to Relay."

## Setup (about 30 minutes)

### 1. Database (Supabase)

1. Create a new Supabase project (the free plan is fine). Save the database password it gives you.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_relay.sql`, and click **Run**.
3. Click **Connect** at the top of the project and copy the **Transaction pooler** connection string (port 6543). Put your database password in it and add `?sslmode=require` to the end. That's your `DATABASE_URL`.

### 2. Secrets

```bash
npm install
npm run secrets
```

This prints four values: `RELAY_CLAUDE_TOKEN`, `RELAY_CHATGPT_TOKEN`, `RELAY_DASHBOARD_PASSWORD` and `CRON_SECRET`. Save them in your password manager.

### 3. Deploy (Vercel)

1. Push this folder to a **private** GitHub repo.
2. In Vercel, **Add New > Project** and import the repo. Next.js is detected automatically.
3. Under **Environment Variables**, add `DATABASE_URL`, the four secrets, and `RELAY_TIMEZONE=America/Denver`.
4. Deploy. Then open `https://YOUR-RELAY.vercel.app/api/health`. It should say `"ok": true`.
5. Open `https://YOUR-RELAY.vercel.app` and sign in with your dashboard password.

The nightly job in `vercel.json` is picked up automatically. Vercel sends `CRON_SECRET` with each run. Vercel cron runs on UTC, so `vercel.json` schedules it at 08:00 and 09:00 UTC and only the run that lands on 2 AM Mountain does the work. That keeps it at 2 AM through daylight saving changes.

Vercel's free Hobby plan is meant for personal, non-commercial projects. Relay supports your business, so put it on your Pro team if you already have one for your other apps.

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

Follow `integrations/claude/standing-instructions.md`. Short version: Settings > Connectors > Add custom connector, URL `https://YOUR-RELAY.vercel.app/mcp/YOUR_RELAY_CLAUDE_TOKEN`, then choose Always allow for the Relay tools.

### 6. Connect Claude Code

```bash
# The MCP tools (save, search, complete handoffs)
claude mcp add --transport http --scope user relay "https://YOUR-RELAY.vercel.app/mcp/YOUR_RELAY_CLAUDE_TOKEN?surface=code"

# The session start hook (automatic briefing)
mkdir -p ~/.claude/hooks ~/.config/relay
cp integrations/claude-code/relay-briefing.sh ~/.claude/hooks/
chmod +x ~/.claude/hooks/relay-briefing.sh
printf 'RELAY_URL=https://YOUR-RELAY.vercel.app\nRELAY_CLAUDE_TOKEN=YOUR_RELAY_CLAUDE_TOKEN\n' > ~/.config/relay/env
chmod 600 ~/.config/relay/env
```

Then merge `integrations/claude-code/settings.snippet.json` into `~/.claude/settings.json` (it adds the hook and pre-approves the Relay tools), and add `integrations/claude-code/CLAUDE.snippet.md` to `~/.claude/CLAUDE.md`. Start a new Claude Code session: the briefing shows up on its own.

### 7. Connect ChatGPT

Follow `integrations/chatgpt/gpt-instructions.md` to create the **Morgan** custom GPT with Relay actions. Use the Bearer token `RELAY_CHATGPT_TOKEN`, and import the schema from `https://YOUR-RELAY.vercel.app/api/v1/openapi.json`. Keep it shared as Only me.

Use Morgan for your business, planning and script chats. Regular ChatGPT chats can't reach Relay.

### 8. Try it

1. In Morgan: "We're moving the Makado beta to January. Have Claude update the launch checklist."
2. In Claude Code: start a session. The briefing shows the decision and the handoff.
3. Finish the work, and Claude marks the handoff done. Morgan sees that in its next briefing.

## Security

- Each assistant has its own token, so Relay always knows who saved what, and you can revoke one without touching the other. To rotate one, run `npm run secrets`, update the variable in Vercel, redeploy, and update the connector, GPT or `~/.config/relay/env`.
- The Claude connector URL contains the token. Treat the whole URL like a password.
- Tables live in a private `relay` schema with row level security on, so Supabase's public API can't reach them.
- Relay tells both assistants never to save passwords, keys, or card, bank or government ID numbers, and refuses saves that look like they contain one.
- The dashboard uses a signed, HTTP only session cookie that lasts 30 days. Changing `RELAY_DASHBOARD_PASSWORD` signs out every browser.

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

**Surfaces** give each place an assistant runs its own read receipt. The Claude token defaults to `app`, the ChatGPT token to `morgan`, and Claude Code uses `?surface=code`.

**Optional environment variables:** `RELAY_UPKEEP_HOUR` (local hour for upkeep, default 2; change the `vercel.json` schedules to match) and `RELAY_PUBLIC_URL` (the URL used in the OpenAPI schema, if auto detection picks the wrong one).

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
