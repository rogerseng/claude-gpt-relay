// npm run connect:claude-code
//
// Connects Claude Code on this computer to Relay in one go:
//   - adds the relay MCP server (user scope, surface=code)
//   - installs the session start hook and its config (~/.config/relay/env)
//   - merges the hook and tool permissions into ~/.claude/settings.json (with a backup)
//   - adds the Relay section to ~/.claude/CLAUDE.md
// Safe to run again. Reads RELAY_PUBLIC_URL and RELAY_CLAUDE_TOKEN from .env.local
// (or the environment).

import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT, cleanUrl, readEnvFile, writePrivate } from "./lib.mjs";

const fileEnv = readEnvFile();
const URL_ = cleanUrl(process.env.RELAY_PUBLIC_URL || process.env.RELAY_URL || fileEnv.RELAY_PUBLIC_URL);
const TOKEN = process.env.RELAY_CLAUDE_TOKEN || fileEnv.RELAY_CLAUDE_TOKEN;
const HOME = process.env.HOME || homedir();
const say = (s = "") => console.log(s);

if (!URL_ || !TOKEN) {
  console.error("\n✗ Need RELAY_PUBLIC_URL and RELAY_CLAUDE_TOKEN. Run `npm run setup` first (it saves them to .env.local).\n");
  process.exit(1);
}

say(`\nConnecting Claude Code to ${URL_}\n`);

// 0. Is Relay reachable yet? Warn but keep going: everything below works once it's live.
try {
  const r = await fetch(`${URL_}/api/health`, { signal: AbortSignal.timeout(8000) });
  const j = await r.json().catch(() => ({}));
  say(j.ok ? "✓ Relay is online" : `! Relay answered but isn't healthy yet (${r.status}). Continuing.`);
} catch {
  say("! Couldn't reach Relay yet (not deployed, or the domain isn't live). Continuing; it'll work once it is.");
}

const claudeDir = join(HOME, ".claude");
const hooksDir = join(claudeDir, "hooks");
const relayCfgDir = join(HOME, ".config", "relay");
mkdirSync(hooksDir, { recursive: true });
mkdirSync(relayCfgDir, { recursive: true });

// 1. Hook script + its config
const hookPath = join(hooksDir, "relay-briefing.sh");
copyFileSync(join(ROOT, "integrations", "claude-code", "relay-briefing.sh"), hookPath);
chmodSync(hookPath, 0o755);
writePrivate(join(relayCfgDir, "env"), `RELAY_URL=${URL_}\nRELAY_CLAUDE_TOKEN=${TOKEN}\n`);
say(`✓ Installed the session start hook (${hookPath})`);

// 2. settings.json merge
const settingsPath = join(claudeDir, "settings.json");
let settings = {};
if (existsSync(settingsPath)) {
  const raw = readFileSync(settingsPath, "utf8");
  try {
    settings = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    console.error(`✗ ${settingsPath} isn't valid JSON, so I left it alone. Merge integrations/claude-code/settings.snippet.json by hand.`);
    settings = null;
  }
  if (settings && !existsSync(`${settingsPath}.before-relay`)) writeFileSync(`${settingsPath}.before-relay`, raw);
}
if (settings) {
  const snippet = JSON.parse(readFileSync(join(ROOT, "integrations", "claude-code", "settings.snippet.json"), "utf8"));
  settings.hooks ??= {};
  settings.hooks.SessionStart ??= [];
  const has = settings.hooks.SessionStart.some((g) => (g.hooks ?? []).some((h) => String(h.command ?? "").includes("relay-briefing.sh")));
  if (!has) settings.hooks.SessionStart.push(...snippet.hooks.SessionStart);
  settings.permissions ??= {};
  settings.permissions.allow ??= [];
  for (const p of snippet.permissions.allow) if (!settings.permissions.allow.includes(p)) settings.permissions.allow.push(p);
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");
  say(`✓ Updated ${settingsPath}${existsSync(`${settingsPath}.before-relay`) ? " (backup: settings.json.before-relay)" : ""}`);
}

// 3. CLAUDE.md section, between markers so re-runs replace it
const mdPath = join(claudeDir, "CLAUDE.md");
const block = `<!-- relay:start -->\n${readFileSync(join(ROOT, "integrations", "claude-code", "CLAUDE.snippet.md"), "utf8").trim()}\n<!-- relay:end -->`;
let md = existsSync(mdPath) ? readFileSync(mdPath, "utf8") : "";
md = /<!-- relay:start -->[\s\S]*?<!-- relay:end -->/.test(md)
  ? md.replace(/<!-- relay:start -->[\s\S]*?<!-- relay:end -->/, block)
  : (md.trim() ? md.replace(/\s*$/, "\n\n") : "") + block + "\n";
writeFileSync(mdPath, md);
say(`✓ Added the Relay section to ${mdPath}`);

// 4. MCP server
const mcpUrl = `${URL_}/mcp/${TOKEN}?surface=code`;
const claudeBin = process.env.CLAUDE_BIN || "claude";
const probe = spawnSync(claudeBin, ["--version"], { encoding: "utf8" });
if (probe.status === 0) {
  spawnSync(claudeBin, ["mcp", "remove", "--scope", "user", "relay"], { encoding: "utf8" });
  const add = spawnSync(claudeBin, ["mcp", "add", "--transport", "http", "--scope", "user", "relay", mcpUrl], { encoding: "utf8" });
  if (add.status === 0) say("✓ Added the relay MCP server to Claude Code");
  else say(`! Couldn't add the MCP server automatically:\n  ${(add.stderr || add.stdout).trim()}\n  Run: claude mcp add --transport http --scope user relay "<your Relay URL>/mcp/<RELAY_CLAUDE_TOKEN>?surface=code"`);
} else {
  say(`! The claude command isn't installed here. After installing Claude Code, run:\n  claude mcp add --transport http --scope user relay "<your Relay URL>/mcp/<RELAY_CLAUDE_TOKEN>?surface=code"\n  (relay-connect.md has it filled in), or just run npm run connect:claude-code again.`);
}

say("\nDone. Start a new Claude Code session and the Relay briefing appears at the top.\n");
