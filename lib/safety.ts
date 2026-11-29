/**
 * Relay refuses to store secrets. This is a best effort check on the text an
 * assistant tries to save, so a slip doesn't end up in shared memory.
 */

const PATTERNS: Array<[string, RegExp]> = [
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["an API key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/],
  ["an API key", /\b(?:sk|rk|pk)_live_[A-Za-z0-9]{16,}/],
  ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["a GitHub token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["a Relay token", /\brelay_(?:claude|chatgpt)_[A-Za-z0-9_-]{16,}/],
  ["an access token", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["a database URL with a password", /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^:\s/]+:[^@\s]+@/i],
  [
    "a password",
    /\b(?:password|passwd|passcode|pwd|pin)\s*(?:is|was|:|=)\s*(?!(?:stored|saved|kept|in|on|at|the|a|an|my|his|her|our|their|managed|shared|reset|changed|set|located|available|required|needed|missing|wrong|correct|expired)\b)["']?[^\s"']{4,}/i,
  ],
  ["a Social Security number", /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/],
  ["a bank account or routing number", /\b(?:account|acct|routing|aba|iban)\s*(?:number|no\.?|#)?\s*(?:is|:|=)?\s*[A-Z]{0,4}\d[\d -]{6,}\d/i],
];

function luhn(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

function hasCardNumber(text: string): boolean {
  const candidates = text.match(/\b\d(?:[ -]?\d){12,18}\b/g) ?? [];
  return candidates.some((c) => {
    const digits = c.replace(/\D/g, "");
    return digits.length >= 13 && digits.length <= 19 && !/^(\d)\1+$/.test(digits) && luhn(digits);
  });
}

/** Returns a description of the sensitive thing found, or null if the text looks clean. */
export function findSecret(text: string): string | null {
  for (const [label, re] of PATTERNS) if (re.test(text)) return label;
  if (hasCardNumber(text)) return "a card number";
  return null;
}
