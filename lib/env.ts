export function env(name: string): string | undefined {
  const v = process.env[name];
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
