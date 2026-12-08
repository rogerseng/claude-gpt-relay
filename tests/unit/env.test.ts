import { afterEach, describe, expect, it, vi } from "vitest";
import { env, requireEnv, timezone } from "@/lib/env";

afterEach(() => vi.unstubAllEnvs());

describe("env", () => {
  it("reads RELAY_ names and trims them", () => {
    vi.stubEnv("RELAY_TIMEZONE", "  America/New_York ");
    expect(env("RELAY_TIMEZONE")).toBe("America/New_York");
  });

  it("falls back to the CEREBRO_ name", () => {
    vi.stubEnv("RELAY_TIMEZONE", "");
    vi.stubEnv("CEREBRO_TIMEZONE", "Europe/London");
    expect(timezone()).toBe("Europe/London");
  });

  it("prefers RELAY_ when both are set, so existing tokens never change", () => {
    vi.stubEnv("RELAY_CLAUDE_TOKEN", "old");
    vi.stubEnv("CEREBRO_CLAUDE_TOKEN", "new");
    expect(env("RELAY_CLAUDE_TOKEN")).toBe("old");
  });

  it("treats blank as missing", () => {
    vi.stubEnv("RELAY_TIMEZONE", "   ");
    vi.stubEnv("CEREBRO_TIMEZONE", "");
    expect(env("RELAY_TIMEZONE")).toBeUndefined();
    expect(timezone()).toBe("America/Denver");
    expect(() => requireEnv("RELAY_TIMEZONE")).toThrow(/Missing environment variable RELAY_TIMEZONE/);
  });
});
