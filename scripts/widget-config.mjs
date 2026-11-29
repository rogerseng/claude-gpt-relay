// npm run widget:config
// Writes mac/Shared/RelayConfig.plist (gitignored) with Relay's address and the widget's read-only token.
import { createHmac } from "node:crypto";
import { join } from "node:path";
import { ROOT, readEnvFile, writePrivate } from "./lib.mjs";

const env = { ...readEnvFile(), ...process.env };
if (!env.RELAY_DASHBOARD_PASSWORD || !env.RELAY_PUBLIC_URL) {
  console.error("Run npm run setup first.");
  process.exit(1);
}
const token = "relay_widget_" + createHmac("sha256", env.RELAY_DASHBOARD_PASSWORD).update("relay-mac-widget-v1").digest("base64url").slice(0, 40);
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>url</key>
	<string>${env.RELAY_PUBLIC_URL.replace(/\/+$/, "")}</string>
	<key>token</key>
	<string>${token}</string>
</dict>
</plist>
`;
writePrivate(join(ROOT, "mac", "Shared", "RelayConfig.plist"), plist);
console.log("✓ Wrote mac/Shared/RelayConfig.plist");
