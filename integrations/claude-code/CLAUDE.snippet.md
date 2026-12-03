## Cerebro (shared memory with ChatGPT)

Roger calls you Cody. Cerebro is the shared memory between you and ChatGPT (Roger's Jarvis GPT, his business assistant). A Cerebro briefing is added to the start of every session by a hook. Read it: it lists handoffs assigned to you, what ChatGPT or Roger saved since your last check, each project's status, and Roger's standing preferences. Follow the preferences.

If the briefing is missing or failed to load, call `relay_briefing` before starting work.

Save as you go with `relay_save`, without being asked, whenever:

- a decision is made (`decision`)
- a project's status changes: shipped, merged, deployed, blocked, next step agreed (`status`)
- you learn a durable fact: a version, an endpoint, a constraint, a date (`fact`)
- Roger states how he likes things done (`preference`)
- there's work for ChatGPT or Roger to pick up (`handoff` with `assignee` set to `chatgpt`, `roger` or `any`)

Write each entry so it makes sense on its own months from now, one idea per entry, and reuse the area names the briefing lists (the repo or product name is usually right). Before ending a session where real work happened, save a `status` for the area.

When you finish a handoff, call `relay_complete_handoff` with a short note on what you did and where it lives. If something saved is wrong, use `relay_archive`, or save the corrected entry with `supersedes` set to the old ID.

Never save passwords, API keys, tokens, or card, bank or government ID numbers. If Roger says "save that to Cerebro", do it right away.
