# Set up Jarvis in ChatGPT

Jarvis is Roger's business assistant in ChatGPT. OpenAI is retiring custom GPTs on December 11, 2026 and no longer lets you create new ones, so Jarvis is set up as a plugin plus a project instead. (`gpt-instructions.md` is the old GPT version, kept for reference.)

## 1. Add the Jarvis Relay plugin

1. In ChatGPT, open **Plugins**, click **Add**, then **Add custom MCP server**.
2. Name: `Jarvis Relay` (plain "Relay" is taken by another app).
3. Description: `Shared memory with Jean Claude (Claude)`
4. Connection: **Server URL**, and paste `https://YOUR_RELAY_ADDRESS/mcp/YOUR_RELAY_CHATGPT_TOKEN` (relay-connect.md section 5 has it filled in). The token in the URL is the password.
5. Authentication: **No authentication**.
6. Tick **I understand and want to continue**, then **Create as a plugin** and **Connect**.
7. Open the plugin's **Settings > Permission** and choose **Allow all tools**, so Jarvis can read and save without asking each time.

Relay recognizes the ChatGPT token and sends Jarvis his own instructions, and his saves show up as Jarvis on the dashboard.

## 2. Create the Jarvis project

1. In the sidebar, add a new project named **Jarvis**.
2. Open its **⋯ > Project settings** and paste `jarvis-project-instructions.md` into **Instructions**. Save.

## 3. Check it

Start a chat in the Jarvis project and say "What's new from Jean Claude?" It should call relay_briefing and summarize it.
