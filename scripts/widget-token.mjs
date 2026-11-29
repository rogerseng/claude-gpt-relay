// Prints the Mac widget's read-only token (derived from RELAY_DASHBOARD_PASSWORD in .env.local).
import { createHmac } from "node:crypto";
import { readEnvFile } from "./lib.mjs";

const env = { ...readEnvFile(), ...process.env };
if (!env.RELAY_DASHBOARD_PASSWORD) {
  console.error("Run npm run setup first.");
  process.exit(1);
}
const token = "relay_widget_" + createHmac("sha256", env.RELAY_DASHBOARD_PASSWORD).update("relay-mac-widget-v1").digest("base64url").slice(0, 40);
process.stdout.write(token);
