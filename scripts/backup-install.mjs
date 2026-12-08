// npm run backup:install
// Sets up the nightly Cerebro backup on this Mac:
//   1. writes the backup token to ~/.config/relay/env (private, 600)
//   2. copies scripts/backup.mjs to ~/Library/Application Support/Cerebro/
//   3. installs a launchd job that runs it every night at 3:30 AM (and on wake if the Mac was asleep then)
// Run it again after changing scripts/backup.mjs or the dashboard password. `npm run backup:install -- --remove` undoes it.
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT, readEnvFile } from "./lib.mjs";

const LABEL = "com.cerebro.backup";
const home = homedir();
const appDir = join(home, "Library", "Application Support", "Cerebro");
const plistPath = join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
const logPath = join(home, "Library", "Logs", "cerebro-backup.log");
const confPath = join(home, ".config", "relay", "env");
const uid = process.getuid();

function launchctl(...a) {
  try {
    execFileSync("launchctl", a, { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

if (process.argv.includes("--remove")) {
  launchctl("bootout", `gui/${uid}/${LABEL}`);
  if (existsSync(plistPath)) unlinkSync(plistPath);
  console.log("✓ Nightly backup removed. Saved backups were left where they are.");
  process.exit(0);
}

const env = { ...readEnvFile(), ...process.env };
const pw = env.RELAY_DASHBOARD_PASSWORD ?? env.CEREBRO_DASHBOARD_PASSWORD;
const token =
  env.RELAY_BACKUP_TOKEN ??
  (pw && "relay_backup_" + createHmac("sha256", pw).update("relay-backup-v1").digest("base64url").slice(0, 40));
const url = (env.RELAY_PUBLIC_URL ?? "").replace(/\/+$/, "");
if (!token || !url) {
  console.error("✗ .env.local needs RELAY_DASHBOARD_PASSWORD (or RELAY_BACKUP_TOKEN) and RELAY_PUBLIC_URL.");
  process.exit(1);
}

// 1. Token and address in ~/.config/relay/env, keeping every other line as it is.
mkdirSync(join(home, ".config", "relay"), { recursive: true });
let lines = existsSync(confPath) ? readFileSync(confPath, "utf8").split(/\r?\n/).filter((l) => l !== "") : [];
const has = (k) => lines.some((l) => l.match(new RegExp(`^\\s*(export\\s+)?${k}=`)));
lines = lines.filter((l) => !l.match(/^\s*(export\s+)?RELAY_BACKUP_TOKEN=/));
lines.push(`RELAY_BACKUP_TOKEN=${token}`);
if (!has("RELAY_URL")) lines.push(`RELAY_URL=${url}`);
writeFileSync(confPath, lines.join("\n") + "\n", { mode: 0o600 });
chmodSync(confPath, 0o600);
console.log("✓ Backup token saved in ~/.config/relay/env");

// 2. The script itself, outside the repo so the job doesn't depend on where the repo lives.
mkdirSync(appDir, { recursive: true });
copyFileSync(join(ROOT, "scripts", "backup.mjs"), join(appDir, "backup.mjs"));
console.log(`✓ Copied backup.mjs to ${appDir}`);

// 3. The launchd job.
const node = process.execPath;
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${LABEL}</string>
	<key>ProgramArguments</key>
	<array>
		<string>${node}</string>
		<string>${join(appDir, "backup.mjs")}</string>
	</array>
	<key>StartCalendarInterval</key>
	<dict>
		<key>Hour</key>
		<integer>3</integer>
		<key>Minute</key>
		<integer>30</integer>
	</dict>
	<key>StandardOutPath</key>
	<string>${logPath}</string>
	<key>StandardErrorPath</key>
	<string>${logPath}</string>
	<key>ProcessType</key>
	<string>Background</string>
</dict>
</plist>
`;
mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
writeFileSync(plistPath, plist);
launchctl("bootout", `gui/${uid}/${LABEL}`);
if (!launchctl("bootstrap", `gui/${uid}`, plistPath)) {
  console.error(`✗ launchctl could not load ${plistPath}`);
  process.exit(1);
}
console.log(`✓ Nightly backup scheduled for 3:30 AM. Log: ${logPath}`);
console.log(`  Run one now: launchctl kickstart gui/${uid}/${LABEL}`);
