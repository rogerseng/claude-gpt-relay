// Small helpers shared by the setup scripts.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ENV_FILE = join(ROOT, ".env.local");
export const DEFAULT_PUBLIC_URL = "https://relay.sengbot.com";

export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

export function readEnvFile(path = ENV_FILE) {
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
}

export function writePrivate(path, text) {
  writeFileSync(path, text, { mode: 0o600 });
  chmodSync(path, 0o600);
}

export function newSecrets() {
  const b64 = (n) => randomBytes(n).toString("base64url");
  return {
    RELAY_CLAUDE_TOKEN: `relay_claude_${b64(32)}`,
    RELAY_CHATGPT_TOKEN: `relay_chatgpt_${b64(32)}`,
    RELAY_DASHBOARD_PASSWORD: b64(18),
    CRON_SECRET: randomBytes(32).toString("hex"),
  };
}

export function migrationFiles() {
  const dir = join(ROOT, "supabase", "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => ({ name: f, sql: readFileSync(join(dir, f), "utf8") }));
}

export function cleanUrl(u) {
  let s = (u ?? "").trim().replace(/\/+$/, "");
  if (s && !/^https?:\/\//.test(s)) s = "https://" + s;
  return s;
}
