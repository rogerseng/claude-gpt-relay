import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";
import { RelayError } from "./errors";

export type Assistant = "claude" | "chatgpt" | "roger" | "system";

export interface Actor {
  assistant: Assistant;
  surface: string;
  /** Read receipt key, e.g. "claude:code". */
  reader: string;
}

const DEFAULT_SURFACE: Record<Assistant, string> = {
  claude: "app",
  chatgpt: "jarvis",
  roger: "dashboard",
  system: "upkeep",
};

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) {
    timingSafeEqual(ab, ab);
    return false;
  }
  return timingSafeEqual(ab, bb);
}

export function normalizeSurface(raw: string | null | undefined, assistant: Assistant): string {
  const s = (raw ?? "").toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  return s || DEFAULT_SURFACE[assistant];
}

export function makeActor(assistant: Assistant, surface?: string | null): Actor {
  const s = normalizeSurface(surface, assistant);
  return { assistant, surface: s, reader: `${assistant}:${s}` };
}

/** Map a raw token to an assistant. Returns null if it matches neither. */
export function assistantForToken(token: string | null | undefined): "claude" | "chatgpt" | null {
  if (!token) return null;
  const claude = env("RELAY_CLAUDE_TOKEN");
  const chatgpt = env("RELAY_CHATGPT_TOKEN");
  if (claude && safeEqual(token, claude)) return "claude";
  if (chatgpt && safeEqual(token, chatgpt)) return "chatgpt";
  return null;
}

export function actorFromRequest(req: Request): Actor {
  const header = req.headers.get("authorization") ?? "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  const assistant = assistantForToken(m?.[1]?.trim());
  if (!assistant) {
    throw new RelayError(401, "unauthorized", "Missing or invalid Cerebro token. Send Authorization: Bearer <token>.");
  }
  const url = new URL(req.url);
  return makeActor(assistant, url.searchParams.get("surface") ?? req.headers.get("x-relay-surface"));
}

/* ---------- Dashboard session ---------- */

export const SESSION_COOKIE = "relay_session";
const SESSION_DAYS = 365;

function sessionKey(): Buffer {
  const pw = env("RELAY_DASHBOARD_PASSWORD");
  if (!pw) throw new RelayError(500, "not_configured", "RELAY_DASHBOARD_PASSWORD is not set.");
  return createHmac("sha256", "relay-dashboard-session").update(pw).digest();
}

export function checkDashboardPassword(input: string): boolean {
  const pw = env("RELAY_DASHBOARD_PASSWORD");
  return !!pw && safeEqual(input, pw);
}

export function createSessionValue(now = Date.now()): { value: string; maxAge: number } {
  const exp = Math.floor(now / 1000) + SESSION_DAYS * 86400;
  const sig = createHmac("sha256", sessionKey()).update(String(exp)).digest("base64url");
  return { value: `${exp}.${sig}`, maxAge: SESSION_DAYS * 86400 };
}

export function verifySessionValue(value: string | undefined | null): boolean {
  if (!value) return false;
  const [expStr, sig] = value.split(".");
  const exp = Number(expStr);
  if (!exp || !sig || exp < Date.now() / 1000) return false;
  try {
    const expected = createHmac("sha256", sessionKey()).update(String(exp)).digest("base64url");
    return safeEqual(sig, expected);
  } catch {
    return false;
  }
}

/* ---------- Mac widget (read only) ---------- */

/** A read-only token for the Mac widget, derived from the dashboard password so no extra setting is needed. */
export function widgetToken(): string | null {
  const pw = env("RELAY_DASHBOARD_PASSWORD");
  if (!pw) return null;
  return "relay_widget_" + createHmac("sha256", pw).update("relay-mac-widget-v1").digest("base64url").slice(0, 40);
}

export function isWidgetRequest(req: Request): boolean {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  const expected = widgetToken();
  return !!m && !!expected && safeEqual(m[1].trim(), expected);
}

/* ---------- Backups (read only, everything) ---------- */

/**
 * The token the nightly backup uses to download everything. Set RELAY_BACKUP_TOKEN to choose one; otherwise it is
 * derived from the dashboard password (like the widget token), so no extra setting is needed.
 */
export function backupToken(): string | null {
  const own = env("RELAY_BACKUP_TOKEN");
  if (own) return own;
  const pw = env("RELAY_DASHBOARD_PASSWORD");
  if (!pw) return null;
  return "relay_backup_" + createHmac("sha256", pw).update("relay-backup-v1").digest("base64url").slice(0, 40);
}

export function isBackupRequest(req: Request): boolean {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  const expected = backupToken();
  return !!m && !!expected && safeEqual(m[1].trim(), expected);
}
