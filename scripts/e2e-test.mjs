// End to end checks against a running Relay server. Run it against an EMPTY database:
// it creates test entries.
//
//   RELAY_URL=http://localhost:3000 RELAY_CLAUDE_TOKEN=... RELAY_CHATGPT_TOKEN=... \
//   CRON_SECRET=... RELAY_DASHBOARD_PASSWORD=... npm run test:e2e

import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const need = ["RELAY_URL", "RELAY_CLAUDE_TOKEN", "RELAY_CHATGPT_TOKEN", "CRON_SECRET", "RELAY_DASHBOARD_PASSWORD"];
const missing = need.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing ${missing.join(", ")}`);
  process.exit(1);
}
const BASE = process.env.RELAY_URL.replace(/\/+$/, "");
const CLAUDE = process.env.RELAY_CLAUDE_TOKEN;
const GPT = process.env.RELAY_CHATGPT_TOKEN;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const RUN = Date.now().toString(36);

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL ${name}\n       ${err?.message ?? err}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function api(method, path, { token = GPT, body, headers = {}, redirect = "manual" } = {}) {
  const res = await fetch(BASE + path, {
    method,
    redirect,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

async function mcpClient(surface, token = CLAUDE) {
  const client = new Client({ name: "relay-e2e", version: "1.0.0" });
  const url = new URL(`${BASE}/mcp/${encodeURIComponent(token)}${surface ? `?surface=${surface}` : ""}`);
  await client.connect(new StreamableHTTPClientTransport(url));
  return client;
}
const toolText = (r) => r.content.map((c) => c.text ?? "").join("\n");

const ids = {};
const T = {
  decision: `Makado beta moves to January (${RUN})`,
  handoff: `Update the Makado launch checklist for January (${RUN})`,
  status: `Makado launch checklist updated (${RUN})`,
  pref: `Scripts open with the hook in the first line (${RUN})`,
  pref2: `Scripts open with the hook in the first five seconds (${RUN})`,
};

console.log(`\nRelay end to end checks against ${BASE}\n`);

/* ---------- Basics ---------- */

await check("health reports ok", async () => {
  const r = await api("GET", "/api/health", { token: null });
  assert(r.status === 200 && r.json?.ok === true, `got ${r.status} ${r.text}`);
});

await check("OpenAPI schema lists all six actions", async () => {
  const r = await api("GET", "/api/v1/openapi.json", { token: null });
  const ops = Object.values(r.json?.paths ?? {}).flatMap((p) => Object.values(p).map((o) => o.operationId));
  for (const op of ["getBriefing", "saveEntry", "searchEntries", "getEntry", "archiveEntry", "completeHandoff"]) {
    assert(ops.includes(op), `missing ${op}`);
  }
  assert(r.json.servers?.[0]?.url?.startsWith("http"), "missing servers url");
});

await check("REST without a token is refused", async () => {
  const r = await api("GET", "/api/v1/briefing", { token: null });
  assert(r.status === 401, `got ${r.status}`);
});

await check("REST with a wrong token is refused", async () => {
  const r = await api("GET", "/api/v1/briefing", { token: "relay_chatgpt_nope" });
  assert(r.status === 401, `got ${r.status}`);
});

await check("ChatGPT's first briefing is a first check", async () => {
  const r = await api("GET", "/api/v1/briefing?peek=true");
  assert(r.status === 200 && r.json.first_check === true && r.json.reader === "chatgpt:jarvis", r.text);
});

/* ---------- ChatGPT saves ---------- */

await check("ChatGPT saves a decision", async () => {
  const r = await api("POST", "/api/v1/entries", {
    body: { kind: "decision", area: "makado", title: T.decision, body: "Beta testers get access the first week of January." },
  });
  assert(r.status === 201 && r.json.entry.author === "chatgpt", r.text);
  ids.decision = r.json.entry.id;
});

await check("ChatGPT hands work to Claude", async () => {
  const r = await api("POST", "/api/v1/entries", {
    body: { kind: "handoff", area: "makado", title: T.handoff, body: "Push every date back one month.", assignee: "claude" },
  });
  assert(r.status === 201 && r.json.entry.handoff_state === "open" && r.json.entry.assignee === "claude", r.text);
  ids.handoff = r.json.entry.id;
});

await check("saving the exact same thing twice returns the original", async () => {
  const r = await api("POST", "/api/v1/entries", {
    body: { kind: "decision", area: "makado", title: T.decision, body: "Beta testers get access the first week of January." },
  });
  assert(r.status === 200 && r.json.duplicate === true && r.json.entry.id === ids.decision, r.text);
});

await check("secrets are refused", async () => {
  const r = await api("POST", "/api/v1/entries", {
    body: { kind: "fact", area: "general", title: "Stripe key", body: ["sk", "live", "51H" + "x".repeat(26) + "ABC"].join("_") },
  });
  assert(r.status === 422 && r.json.error === "looks_sensitive", r.text);
});

await check("card numbers are refused", async () => {
  const r = await api("POST", "/api/v1/entries", {
    body: { kind: "fact", area: "general", title: "Company card", body: "4242 4242 4242 4242" },
  });
  assert(r.status === 422, r.text);
});

await check("an assignee on a non-handoff is refused", async () => {
  const r = await api("POST", "/api/v1/entries", { body: { kind: "note", area: "x", title: "x", assignee: "claude" } });
  assert(r.status === 400, r.text);
});

await check("an unknown kind is refused", async () => {
  const r = await api("POST", "/api/v1/entries", { body: { kind: "idea", area: "x", title: "x" } });
  assert(r.status === 400 && r.json.error === "invalid_input", r.text);
});

await check("areas are normalized to slugs", async () => {
  const r = await api("POST", "/api/v1/entries", {
    body: { kind: "fact", area: "Brand Deals", title: `Net 30 is the default payment term (${RUN})` },
  });
  assert(r.status === 201 && r.json.entry.area === "brand-deals", r.text);
  ids.fact = r.json.entry.id;
});

/* ---------- Claude over MCP ---------- */

let code;
await check("MCP client connects and lists the six tools", async () => {
  code = await mcpClient("code");
  const { tools } = await code.listTools();
  const names = tools.map((t) => t.name).sort();
  const want = ["relay_archive", "relay_briefing", "relay_complete_handoff", "relay_get", "relay_save", "relay_search"];
  // The six relay_ tools must always be there; the read-only makado_ lookups come on top of them.
  assert(JSON.stringify(names.filter((n) => n.startsWith("relay_"))) === JSON.stringify(want), names.join(","));
  assert(names.every((n) => n.startsWith("relay_") || n.startsWith("makado_")), names.join(","));
});

await check("MCP server sends instructions to check in and save", async () => {
  const ins = code.getInstructions() ?? "";
  assert(ins.includes("relay_briefing") && ins.includes("relay_save"), ins.slice(0, 80));
});

await check("MCP with a wrong token is refused", async () => {
  const r = await fetch(`${BASE}/mcp/nope`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert(r.status === 401, `got ${r.status}`);
});

await check("MCP GET is not allowed", async () => {
  const r = await fetch(`${BASE}/mcp/${CLAUDE}`);
  assert(r.status === 405, `got ${r.status}`);
});

await check("Claude Code's briefing shows the handoff and the decision", async () => {
  const t = toolText(await code.callTool({ name: "relay_briefing", arguments: {} }));
  assert(t.includes(T.handoff) && t.includes("NEW"), "handoff missing");
  assert(t.includes(T.decision), "decision missing");
  assert(t.includes("brand-deals"), "known areas missing");
});

await check("a second Claude Code briefing has nothing new", async () => {
  const t = toolText(await code.callTool({ name: "relay_briefing", arguments: {} }));
  // It may still be listed under "Earlier, possibly already seen", on purpose, but not as new.
  const newPart = t.split("## New since your last check")[1]?.split("\n## ")[0] ?? "";
  assert(!newPart.includes(T.decision), "decision shown again as new");
  assert(t.includes(T.handoff), "open handoff should still be listed");
});

await check("the Claude app keeps its own read receipt", async () => {
  const app = await mcpClient(null);
  const t = toolText(await app.callTool({ name: "relay_briefing", arguments: { peek: true } }));
  assert(t.includes("Claude (app)") && t.includes(T.decision), "app should still see the decision");
  await app.close();
});

await check("Claude saves a status over MCP", async () => {
  const t = toolText(
    await code.callTool({
      name: "relay_save",
      arguments: { kind: "status", area: "makado", title: T.status, body: "Checklist dates moved to January." },
    }),
  );
  assert(t.startsWith("Saved ["), t);
});

await check("relay_search finds the decision", async () => {
  const t = toolText(await code.callTool({ name: "relay_search", arguments: { query: "beta January", area: "makado" } }));
  assert(t.includes(T.decision), t.slice(0, 200));
});

await check("relay_get works with an 8 character ID", async () => {
  const t = toolText(await code.callTool({ name: "relay_get", arguments: { id: ids.decision.slice(0, 8) } }));
  assert(t.includes(T.decision) && t.includes("first week of January"), t.slice(0, 200));
});

await check("Claude completes the handoff", async () => {
  const t = toolText(
    await code.callTool({ name: "relay_complete_handoff", arguments: { id: ids.handoff.slice(0, 8), note: "All dates moved in the checklist." } }),
  );
  assert(t.startsWith("Marked ["), t);
});

await check("completing it again is harmless", async () => {
  const t = toolText(await code.callTool({ name: "relay_complete_handoff", arguments: { id: ids.handoff } }));
  assert(t.includes("already done"), t);
});

await check("relay_save refuses a secret", async () => {
  const r = await code.callTool({ name: "relay_save", arguments: { kind: "fact", area: "general", title: "db", body: "password: hunter22" } });
  assert(r.isError === true, toolText(r));
});

/* ---------- ChatGPT sees Claude's work ---------- */

await check("Jarvis's briefing shows Claude's status and the finished handoff", async () => {
  const r = await api("GET", "/api/v1/briefing?peek=true");
  const changes = r.json.changes_since_last_check;
  assert(changes.some((c) => c.title === T.status && c.event === "new"), "status missing");
  const h = changes.find((c) => c.title === T.handoff);
  assert(h && h.handoff_state === "done" && h.completion_note?.includes("All dates"), "completed handoff missing");
  assert(r.json.project_status.some((s) => s.title === T.status), "project status missing");
});

await check("peek does not move the read receipt", async () => {
  const r = await api("GET", "/api/v1/briefing?peek=true");
  assert(r.json.first_check === true && r.json.changes_since_last_check.length > 0, r.text.slice(0, 200));
});

await check("after a real check, Jarvis has nothing new", async () => {
  await api("GET", "/api/v1/briefing");
  const r = await api("GET", "/api/v1/briefing");
  assert(r.json.first_check === false && r.json.counts.changes_since_last_check === 0, JSON.stringify(r.json.counts));
});

await check("Jarvis's own saves don't show up as new to Jarvis", async () => {
  await api("POST", "/api/v1/entries", { body: { kind: "note", area: "makado", title: `Jarvis note (${RUN})` } });
  const r = await api("GET", "/api/v1/briefing?peek=true");
  assert(r.json.counts.changes_since_last_check === 0, JSON.stringify(r.json.counts));
});

await check("getEntry works with an 8 character ID", async () => {
  const r = await api("GET", `/api/v1/entries/${ids.decision.slice(0, 8)}`);
  assert(r.status === 200 && r.json.entry.id === ids.decision, r.text);
});

await check("getEntry rejects bad and unknown IDs", async () => {
  const bad = await api("GET", "/api/v1/entries/not-an-id");
  const unknown = await api("GET", "/api/v1/entries/00000000");
  assert(bad.status === 400 && unknown.status === 404, `${bad.status} ${unknown.status}`);
});

await check("searchEntries filters by kind and area", async () => {
  const r = await api("GET", "/api/v1/entries/search?kind=status&area=makado");
  assert(r.status === 200 && r.json.entries.length >= 1 && r.json.entries.every((e) => e.kind === "status"), r.text.slice(0, 200));
});

await check("a new preference can supersede an old one", async () => {
  const a = await api("POST", "/api/v1/entries", { body: { kind: "preference", area: "youtube", title: T.pref } });
  const b = await api("POST", "/api/v1/entries", { body: { kind: "preference", area: "youtube", title: T.pref2, supersedes: a.json.entry.short_id } });
  assert(b.status === 201 && b.json.superseded?.id === a.json.entry.id && b.json.superseded.archived_at, b.text);
  ids.pref2 = b.json.entry.id;
});

await check("archiveEntry hides an entry from search until include_archived", async () => {
  const r = await api("POST", `/api/v1/entries/${ids.fact.slice(0, 8)}/archive`, { body: { reason: "test" } });
  assert(r.status === 200 && r.json.entry.archived_at, r.text);
  const hidden = await api("GET", `/api/v1/entries/search?query=${encodeURIComponent("Net 30")}`);
  const shown = await api("GET", `/api/v1/entries/search?query=${encodeURIComponent("Net 30")}&include_archived=true`);
  assert(!hidden.json.entries.some((e) => e.id === ids.fact), "still visible");
  assert(shown.json.entries.some((e) => e.id === ids.fact), "not found with include_archived");
});

await check("completeHandoff refuses a non-handoff", async () => {
  const r = await api("POST", `/api/v1/handoffs/${ids.decision.slice(0, 8)}/complete`, { body: {} });
  assert(r.status === 400 && r.json.error === "not_a_handoff", r.text);
});

await check("the text briefing has every section", async () => {
  const r = await api("GET", "/api/v1/briefing?format=text&surface=e2e&peek=true", { token: CLAUDE });
  assert(r.headers.get("content-type")?.startsWith("text/plain"), "not text");
  for (const h of ["# Cerebro intelligence briefing for Claude (e2e)", "## Handoffs for you", "## New since your last check", "## Project status", "## Roger's standing preferences", "## Known areas"]) {
    assert(r.text.includes(h), `missing ${h}`);
  }
  assert(r.text.includes(T.pref2), "preference missing");
});

await check("the Claude Code hook script prints the briefing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "relay-e2e-"));
  const envFile = join(dir, "env");
  writeFileSync(envFile, `RELAY_URL=${BASE}\nRELAY_CLAUDE_TOKEN=${CLAUDE}\n`);
  const r = spawnSync("bash", [join(root, "integrations/claude-code/relay-briefing.sh")], {
    input: JSON.stringify({ hook_event_name: "SessionStart", source: "compact" }),
    env: { ...process.env, RELAY_ENV_FILE: envFile, RELAY_SURFACE: "hooktest" },
    encoding: "utf8",
  });
  assert(r.status === 0 && r.stdout.includes("# Cerebro intelligence briefing for Claude (hooktest)") && r.stdout.includes("peek"), r.stdout + r.stderr);
});

/* ---------- Nightly upkeep ---------- */

/* ---------- Private areas (church work) ---------- */

const derived = (label, purpose) =>
  label + createHmac("sha256", process.env.RELAY_DASHBOARD_PASSWORD).update(purpose).digest("base64url").slice(0, 40);
const CHURCH = { note: `Bishopric agenda order ${RUN}`, handoff: `Draft the ward email ${RUN}` };
const churchIds = {};

await check("GPT saves church work in the private ward-clerk area", async () => {
  const n = await api("POST", "/api/v1/entries", { body: { kind: "note", area: "Ward Clerk", title: CHURCH.note } });
  const h = await api("POST", "/api/v1/entries", { body: { kind: "handoff", area: "ward-clerk", title: CHURCH.handoff, assignee: "claude" } });
  assert(n.status === 201 || n.status === 200, n.text.slice(0, 200));
  assert(h.status === 201 || h.status === 200, h.text.slice(0, 200));
  churchIds.note = n.json.entry.id;
  churchIds.handoff = h.json.entry.id;
  assert(n.json.entry.area === "ward-clerk", n.json.entry.area);
});

await check("Claude's briefing leaves church work out but says it is there", async () => {
  const t = toolText(await code.callTool({ name: "relay_briefing", arguments: { peek: true } }));
  assert(!t.includes(CHURCH.note) && !t.includes(CHURCH.handoff), "church entry leaked into the briefing");
  assert(/Private, left out of this briefing.*ward-clerk\. 1 open handoff is waiting there/.test(t), "private-areas line missing");
  assert(!/^ward-clerk \(/m.test(t) && !t.includes(", ward-clerk ("), "ward-clerk listed as a known area");
});

await check("GPT's JSON briefing leaves church work out", async () => {
  const r = await api("GET", "/api/v1/briefing?peek=true");
  const all = JSON.stringify(r.json);
  assert(r.status === 200 && !all.includes(CHURCH.note) && !all.includes(CHURCH.handoff), "church entry in GPT's briefing");
  assert(JSON.stringify(r.json.private_areas ?? r.json.briefing?.private_areas) === '["ward-clerk"]', "private_areas missing");
});

await check("default search leaves church work out; naming the area finds it", async () => {
  const plain = toolText(await code.callTool({ name: "relay_search", arguments: { query: RUN } }));
  assert(!plain.includes(CHURCH.note), "found without naming the area");
  const named = toolText(await code.callTool({ name: "relay_search", arguments: { query: RUN, area: "ward-clerk" } }));
  assert(named.includes(CHURCH.note) && named.includes(CHURCH.handoff), named.slice(0, 200));
  const rest = await api("GET", `/api/v1/entries/search?query=${encodeURIComponent(RUN)}`);
  assert(!rest.json.entries.some((e) => e.area === "ward-clerk"), "REST search leaked church work");
  const restNamed = await api("GET", `/api/v1/entries/search?query=${encodeURIComponent(RUN)}&area=ward-clerk`);
  assert(restNamed.json.entries.length === 2, `got ${restNamed.json.entries.length}`);
});

await check("relay_get still opens a church entry by ID", async () => {
  const t = toolText(await code.callTool({ name: "relay_get", arguments: { id: churchIds.note.slice(0, 8) } }));
  assert(t.includes(CHURCH.note), t.slice(0, 200));
});

await check("the Mac widget leaves church work out", async () => {
  const r = await api("GET", "/api/v1/widget", { token: derived("relay_widget_", "relay-mac-widget-v1") });
  assert(r.status === 200, `got ${r.status}`);
  assert(!r.text.includes(CHURCH.note) && !r.text.includes(CHURCH.handoff), "church entry on the widget");
});

await check("the export (backups) still holds church work", async () => {
  const r = await api("GET", "/api/v1/export", { token: derived("relay_backup_", "relay-backup-v1") });
  assert(r.status === 200, `got ${r.status}`);
  const ids_ = r.json.tables.entries.map((e) => e.id);
  assert(ids_.includes(churchIds.note) && ids_.includes(churchIds.handoff), "church entries missing from export");
});

await check("upkeep without CRON_SECRET is refused", async () => {
  const r = await api("GET", "/api/cron/upkeep", { token: null });
  assert(r.status === 401, `got ${r.status}`);
});

await check("scheduled upkeep only runs at the upkeep hour", async () => {
  const r = await api("GET", "/api/cron/upkeep", { token: process.env.CRON_SECRET });
  assert(r.status === 200 && r.json.ok && (r.json.ran === true || typeof r.json.skipped === "string"), r.text);
});

await check("forced upkeep runs and reports what it did", async () => {
  const r = await api("GET", "/api/cron/upkeep?force=1", { token: process.env.CRON_SECRET });
  assert(r.status === 200 && r.json.ran === true && typeof r.json.archived_duplicates === "number", r.text);
});

/* ---------- Dashboard ---------- */

await check("the dashboard sends signed out visitors to login", async () => {
  const r = await api("GET", "/", { token: null });
  assert([303, 307, 308].includes(r.status) && r.headers.get("location")?.includes("/login"), `got ${r.status}`);
});

await check("a wrong dashboard password is refused", async () => {
  const r = await fetch(`${BASE}/api/auth/login`, { method: "POST", body: new URLSearchParams({ password: "wrong" }), redirect: "manual" });
  assert(r.status === 303 && r.headers.get("location")?.includes("error") && !r.headers.get("set-cookie"), `got ${r.status}`);
});

await check("signing in shows what both assistants saved", async () => {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    body: new URLSearchParams({ password: process.env.RELAY_DASHBOARD_PASSWORD }),
    redirect: "manual",
  });
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
  assert(cookie.startsWith("relay_session="), "no session cookie");
  const page = await fetch(`${BASE}/?kind=decision&limit=500`, { headers: { cookie } });
  const html = await page.text();
  assert(page.status === 200, `got ${page.status}`);
  assert(html.includes(T.decision.replace("(", "(")) || html.includes("Makado beta moves to January"), "decision missing");
  assert(html.includes("Claude") && html.includes("GPT"), "authors missing");
});

await code?.close();
console.log(`\n${passed} passed, ${failed} failed (${passed + failed} checks)\n`);
process.exit(failed ? 1 : 0);
