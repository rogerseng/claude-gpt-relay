import { describe, expect, it } from "vitest";
import { findSecret } from "@/lib/safety";

describe("findSecret", () => {
  it.each([
    ["-----BEGIN RSA PRIVATE KEY-----\nabc", "a private key"],
    ["key sk-ant-" + "a".repeat(30), "an API key"],
    ["sk_live_" + "b".repeat(20), "an API key"],
    ["AKIA" + "ABCDEFGHIJKLMNOP", "an AWS access key"],
    ["ghp_" + "c".repeat(36), "a GitHub token"],
    ["xoxb-1234567890-abc", "a Slack token"],
    ["relay_claude_" + "d".repeat(20), "a Relay token"],
    ["postgres://user:hunter2@db.example.com/x", "a database URL with a password"],
    ["the password is Tr0ub4dor", "a password"],
    ["SSN 123-45-6789", "a Social Security number"],
    ["routing number: 123456789", "a bank account or routing number"],
    ["card 4111 1111 1111 1111", "a card number"],
  ])("catches %s", (text, label) => {
    expect(findSecret(text)).toBe(label);
  });

  it.each([
    "The password is stored in 1Password",
    "Password was reset yesterday",
    "Makado beta moves to January 2027",
    "Phone 801-555-1234, invoice 1234567890123 (not a card)",
    "Order 0000000000000000",
    "Rate is $3,500 for 2 reels",
    "Uses the AIza prefix for Google keys",
  ])("lets ordinary text through: %s", (text) => {
    expect(findSecret(text)).toBeNull();
  });
});
