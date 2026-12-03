# Connect the Claude app to Cerebro

This works in Claude on the web, desktop and mobile. Connectors you add on the web show up everywhere you're signed in.

## 1. Add the connector

1. Open **Settings > Connectors** and click **Add custom connector**.
2. Name: `Cerebro`
3. URL: `https://relay.sengbot.com/mcp/YOUR_RELAY_CLAUDE_TOKEN`
4. Leave the OAuth fields empty and click **Add**.

The token in the URL is the password. Don't paste the URL anywhere you wouldn't paste a password.

## 2. Let it run without asking

1. In **Settings > Connectors**, click **Cerebro** (or **Configure**).
2. Set each Cerebro tool to **Always allow**: `relay_briefing`, `relay_save`, `relay_search`, `relay_get`, `relay_complete_handoff`, `relay_archive`.

If you skip this, Claude stops to ask before every save, which defeats the point.

## 3. Make sure it's on in your chats

In a chat, open the **+** (or the tools menu) under the message box and check that **Cerebro** is turned on. It stays on for new chats once enabled.

## 4. Add the standing instruction

The connector already tells Claude how to use Cerebro, but a line in your profile makes it check in reliably. Open **Settings > Profile**, find **What personal preferences should Claude consider in responses?**, and add:

```
I use Cerebro, a shared memory between you and my ChatGPT business assistant (Jarvis). I call you Cody. At the start of any work chat (business, projects, planning, content, code), call relay_briefing before your first real reply and follow the preferences it lists. As we work, save to Cerebro on your own without asking: decisions, project status changes, durable facts, my preferences, and handoffs for ChatGPT or me. When you finish a handoff, mark it done. Never save passwords, keys, or card, bank or ID numbers.
```

If you use Claude **Projects** for specific work (Makado, brand deals), you can paste the same text into each project's instructions too.

## 5. Check it

Start a new chat and say: "What's new in Cerebro?" Claude should call `relay_briefing` and summarize it. Then say "Save that we're testing Cerebro today as a note" and look for it on your dashboard.

## What Claude sees

The connector sends these instructions to Claude with every conversation (from `lib/mcp.ts`):

- Check in first with `relay_briefing` at the start of work conversations.
- Save decisions, status changes, durable facts, preferences and handoffs as you go, without being asked.
- Mark handoffs done with `relay_complete_handoff` and a short note.
- Archive mistakes, or save a replacement with `supersedes`.
- Never save secrets.

Claude Code and the Claude app use the same token but keep separate read receipts, so each sees everything new to it.
