import { describe, expect, it } from "vitest";
import { isPrivateArea, normalizeArea, privateAreas, saveInput, savedBy, shortId } from "@/lib/entries";

describe("normalizeArea", () => {
  it.each([
    ["Makado", "makado"],
    ["  Brand Deals ", "brand-deals"],
    ["R&D", "r-and-d"],
    ["Café Ölé", "cafe-ole"],
    ["", "general"],
    [null, "general"],
    ["!!!", "general"],
  ])("%s -> %s", (raw, want) => {
    expect(normalizeArea(raw)).toBe(want);
  });

  it("caps the length without a trailing dash", () => {
    const a = normalizeArea("a".repeat(47) + " b c");
    expect(a.length).toBeLessThanOrEqual(48);
    expect(a.endsWith("-")).toBe(false);
  });
});

describe("names and ids", () => {
  it("shortens ids to 8 characters", () => {
    expect(shortId("2e1dde4a-1111-2222-3333-444455556666")).toBe("2e1dde4a");
  });
  it("says who saved something the way Roger reads it", () => {
    expect(savedBy({ author: "roger", surface: "dashboard" })).toBe("Roger");
    expect(savedBy({ author: "system", surface: "upkeep" })).toBe("Cerebro upkeep");
    expect(savedBy({ author: "chatgpt", surface: "jarvis" })).toBe("GPT");
    expect(savedBy({ author: "claude", surface: "code" })).toBe("Claude (code)");
  });
});

describe("saveInput", () => {
  it("accepts a normal save and rejects bad ones", () => {
    expect(saveInput.safeParse({ kind: "fact", title: "Makado beta is in January" }).success).toBe(true);
    expect(saveInput.safeParse({ kind: "fact", title: "   " }).success).toBe(false);
    expect(saveInput.safeParse({ kind: "rumor", title: "x" }).success).toBe(false);
    expect(saveInput.safeParse({ kind: "handoff", title: "x", assignee: "someone" }).success).toBe(false);
  });
});

describe("privateAreas", () => {
  it("defaults to ward-clerk", () => {
    expect(privateAreas(undefined)).toEqual(["ward-clerk"]);
  });
  it("reads a comma-separated list, normalized, without general", () => {
    expect(privateAreas(" Ward Clerk, church ,, General")).toEqual(["ward-clerk", "church"]);
  });
  it("none turns it off", () => {
    expect(privateAreas("none")).toEqual([]);
    expect(privateAreas(" NONE ")).toEqual([]);
  });
  it("matches an area however it is written", () => {
    expect(isPrivateArea("Ward Clerk", ["ward-clerk"])).toBe(true);
    expect(isPrivateArea("makado", ["ward-clerk"])).toBe(false);
    expect(isPrivateArea(undefined, ["ward-clerk"])).toBe(false);
  });
});
