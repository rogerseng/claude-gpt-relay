/**
 * Reads a setting. Every RELAY_* name can also be given as CEREBRO_*. The RELAY_ value wins when both are set,
 * so the tokens GPT and Claude already hold can never be changed by accident.
 */
export function env(name: string): string | undefined {
  const own = process.env[name];
  const v = own && own.trim() ? own : name.startsWith("RELAY_") ? process.env["CEREBRO_" + name.slice(6)] : undefined;
  return v && v.trim() ? v.trim() : undefined;
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export function timezone(): string {
  return env("RELAY_TIMEZONE") ?? "America/Denver";
}

export const REQUIRED_ENV = [
  "DATABASE_URL",
  "RELAY_CLAUDE_TOKEN",
  "RELAY_CHATGPT_TOKEN",
  "RELAY_DASHBOARD_PASSWORD",
  "CRON_SECRET",
] as const;
