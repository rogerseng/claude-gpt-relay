// Prints fresh secrets for Relay. Save them in your password manager.
import { randomBytes } from "node:crypto";

const b64 = (n) => randomBytes(n).toString("base64url");

const values = {
  RELAY_CLAUDE_TOKEN: `relay_claude_${b64(32)}`,
  RELAY_CHATGPT_TOKEN: `relay_chatgpt_${b64(32)}`,
  RELAY_DASHBOARD_PASSWORD: b64(18),
  CRON_SECRET: randomBytes(32).toString("hex"),
};

console.log("\nNew Relay secrets. Save these in your password manager, then add them to Vercel.\n");
for (const [k, v] of Object.entries(values)) console.log(`${k}=${v}`);
console.log("\nAlso set DATABASE_URL and RELAY_TIMEZONE=America/Denver in Vercel.\n");
