import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  actorFromRequest,
  assistantForToken,
  backupToken,
  checkDashboardPassword,
  createSessionValue,
  isBackupRequest,
  isWidgetRequest,
  makeActor,
  normalizeSurface,
  safeEqual,
  verifySessionValue,
  widgetToken,
} from "@/lib/auth";
import { RelayError } from "@/lib/errors";

const CLAUDE = "relay_claude_test_aaaaaaaaaaaaaaaa";
const GPT = "relay_chatgpt_test_bbbbbbbbbbbbbbbb";

beforeEach(() => {
  vi.stubEnv("RELAY_CLAUDE_TOKEN", CLAUDE);
  vi.stubEnv("RELAY_CHATGPT_TOKEN", GPT);
  vi.stubEnv("RELAY_DASHBOARD_PASSWORD", "test-dashboard-pw");
  vi.stubEnv("RELAY_BACKUP_TOKEN", "");
  vi.stubEnv("CEREBRO_BACKUP_TOKEN", "");
});
afterEach(() => vi.unstubAllEnvs());

const req = (headers: Record<string, string> = {}, url = "https://cerebro.test/api/v1/briefing") => new Request(url, { headers });

describe("tokens", () => {
  it("compares safely, including different lengths", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("maps each token to its assistant and rejects anything else", () => {
    expect(assistantForToken(CLAUDE)).toBe("claude");
    expect(assistantForToken(GPT)).toBe("chatgpt");
    expect(assistantForToken("nope")).toBeNull();
    expect(assistantForToken("")).toBeNull();
    expect(assistantForToken(null)).toBeNull();
  });

  it("never matches when a token is not configured", () => {
    vi.stubEnv("RELAY_CLAUDE_TOKEN", "");
    vi.stubEnv("CEREBRO_CLAUDE_TOKEN", "");
    expect(assistantForToken("")).toBeNull();
    expect(assistantForToken(CLAUDE)).toBeNull();
  });
});

describe("actorFromRequest", () => {
  it("reads the bearer token and the surface", () => {
    const a = actorFromRequest(req({ authorization: `Bearer ${CLAUDE}` }, "https://cerebro.test/x?surface=Code"));
    expect(a).toEqual({ assistant: "claude", surface: "code", reader: "claude:code" });
  });

  it("uses the x-relay-surface header, then the default surface", () => {
    expect(actorFromRequest(req({ authorization: `bearer ${GPT}`, "x-relay-surface": "desktop" })).surface).toBe("desktop");
    expect(actorFromRequest(req({ authorization: `Bearer ${GPT}` })).reader).toBe("chatgpt:jarvis");
  });

  it("refuses a missing or wrong token with 401", () => {
    const cases: Record<string, string>[] = [{}, { authorization: "Bearer wrong" }, { authorization: CLAUDE }];
    for (const h of cases) {
      try {
        actorFromRequest(req(h));
        expect.unreachable();
      } catch (err) {
        expect(err).toBeInstanceOf(RelayError);
        expect((err as RelayError).status).toBe(401);
      }
    }
  });
});

describe("surfaces", () => {
  it("normalizes to a short slug", () => {
    expect(normalizeSurface("  My Mac!! App ", "claude")).toBe("my-mac-app");
    expect(normalizeSurface("x".repeat(50), "claude")).toHaveLength(32);
    expect(normalizeSurface("", "roger")).toBe("dashboard");
    expect(makeActor("system").reader).toBe("system:upkeep");
  });
});

describe("dashboard sessions", () => {
  it("checks the password", () => {
    expect(checkDashboardPassword("test-dashboard-pw")).toBe(true);
    expect(checkDashboardPassword("wrong")).toBe(false);
  });

  it("accepts its own cookie and rejects tampered or expired ones", () => {
    const { value, maxAge } = createSessionValue();
    expect(maxAge).toBe(365 * 86400);
    expect(verifySessionValue(value)).toBe(true);
    const [exp, sig] = value.split(".");
    expect(verifySessionValue(`${Number(exp) + 1}.${sig}`)).toBe(false);
    expect(verifySessionValue(`${exp}.x${sig.slice(1)}`)).toBe(false);
    expect(verifySessionValue(createSessionValue(Date.now() - 400 * 86400 * 1000).value)).toBe(false);
    expect(verifySessionValue("")).toBe(false);
    expect(verifySessionValue(null)).toBe(false);
  });

  it("invalidates every session when the password changes", () => {
    const { value } = createSessionValue();
    vi.stubEnv("RELAY_DASHBOARD_PASSWORD", "a-new-password");
    expect(verifySessionValue(value)).toBe(false);
  });
});

describe("widget and backup tokens", () => {
  it("derives distinct read-only tokens from the dashboard password", () => {
    const w = widgetToken()!;
    const b = backupToken()!;
    expect(w).toMatch(/^relay_widget_[A-Za-z0-9_-]{40}$/);
    expect(b).toMatch(/^relay_backup_[A-Za-z0-9_-]{40}$/);
    expect(isWidgetRequest(req({ authorization: `Bearer ${w}` }))).toBe(true);
    expect(isBackupRequest(req({ authorization: `Bearer ${b}` }))).toBe(true);
    expect(isBackupRequest(req({ authorization: `Bearer ${w}` }))).toBe(false);
    expect(isWidgetRequest(req({ authorization: `Bearer ${CLAUDE}` }))).toBe(false);
  });

  it("uses RELAY_BACKUP_TOKEN when it is set", () => {
    vi.stubEnv("RELAY_BACKUP_TOKEN", "my-own-backup-token");
    expect(backupToken()).toBe("my-own-backup-token");
  });

  it("has no tokens without a dashboard password", () => {
    vi.stubEnv("RELAY_DASHBOARD_PASSWORD", "");
    vi.stubEnv("CEREBRO_DASHBOARD_PASSWORD", "");
    expect(widgetToken()).toBeNull();
    expect(backupToken()).toBeNull();
    expect(isBackupRequest(req({ authorization: "Bearer anything" }))).toBe(false);
  });
});
