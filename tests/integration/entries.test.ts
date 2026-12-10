/**
 * Runs Cerebro's real data code against a throwaway Postgres. It only runs when TEST_DATABASE_URL is set, and it
 * refuses anything that looks like a hosted database, so it can never touch production. CI gives it a fresh
 * Postgres container; locally, point it at an empty database you don't mind wiping.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const URL_ = process.env.TEST_DATABASE_URL;
const safe = !!URL_ && /@(localhost|127\.0\.0\.1|\[::1\]|postgres)(:\d+)?\//.test(URL_);
if (URL_ && !safe) throw new Error("TEST_DATABASE_URL must point at a local database (localhost or the CI postgres service).");

describe.runIf(safe)("entries against Postgres", async () => {
  process.env.DATABASE_URL = URL_;
  const { makeActor } = await import("@/lib/auth");
  const E = await import("@/lib/entries");
  const { LIMITS, guardWrite, hit } = await import("@/lib/limits");
  const { checkHealth } = await import("@/lib/health");
  const { db } = await import("@/lib/db");
  const { buildBriefing, renderBriefingText } = await import("@/lib/briefing");

  const claude = makeActor("claude", "code");
  const gpt = makeActor("chatgpt");
  const roger = makeActor("roger");
  let admin: postgres.Sql;

  beforeAll(async () => {
    admin = postgres(URL_!, { max: 1, onnotice: () => {} });
    await admin.unsafe("drop schema if exists relay cascade");
    const dir = join(process.cwd(), "supabase", "migrations");
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await admin.unsafe(readFileSync(join(dir, f), "utf8"));
    // Running the migrations twice must be harmless: Roger pastes them into Supabase by hand.
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await admin.unsafe(readFileSync(join(dir, f), "utf8"));
  });
  beforeEach(async () => {
    await admin.unsafe("truncate relay.entries, relay.rate_limits, relay.heartbeats cascade");
  });
  afterAll(async () => {
    await admin?.end();
    await db().end();
  });

  it("saves an entry with a normalized area and tags", async () => {
    const { entry, duplicate } = await E.saveEntry(claude, { kind: "decision", area: "Brand Deals", title: "Rate is $3,500", tags: ["Q1 Plan", "q1-plan"] });
    expect(duplicate).toBe(false);
    expect(entry).toMatchObject({ area: "brand-deals", tags: ["q1-plan"], author: "claude", surface: "code", last_actor: "claude:code" });
    expect(entry.handoff_state).toBeNull();
  });

  it("returns the existing entry instead of saving a duplicate", async () => {
    const a = await E.saveEntry(claude, { kind: "fact", area: "makado", title: "Beta is in January", body: "Line one\nline two" });
    const b = await E.saveEntry(gpt, { kind: "fact", area: "makado", title: "  beta IS in january ", body: "line one   line two" });
    expect(b.duplicate).toBe(true);
    expect(b.entry.id).toBe(a.entry.id);
  });

  it("refuses secrets and assignees on non-handoffs", async () => {
    await expect(E.saveEntry(claude, { kind: "note", title: "Login", body: "password: hunter22" })).rejects.toMatchObject({ status: 422, code: "looks_sensitive" });
    await expect(E.saveEntry(claude, { kind: "note", title: "x", assignee: "roger" })).rejects.toMatchObject({ code: "assignee_not_allowed" });
    expect(await E.searchEntries({})).toHaveLength(0);
  });

  it("supersedes: the new entry replaces and archives the old one", async () => {
    const old = await E.saveEntry(claude, { kind: "fact", area: "relay", title: "Next.js 15" });
    const neu = await E.saveEntry(claude, { kind: "fact", area: "relay", title: "Next.js 16", supersedes: E.shortId(old.entry.id) });
    expect(neu.entry.supersedes).toBe(old.entry.id);
    expect(neu.superseded?.id).toBe(old.entry.id);
    expect(neu.superseded?.archive_reason).toBe(`Replaced by ${E.shortId(neu.entry.id)}`);
    const active = await E.searchEntries({ area: "relay" });
    expect(active.map((e) => e.title)).toEqual(["Next.js 16"]);
  });

  it("handoffs: open, complete once, reopen", async () => {
    const { entry } = await E.saveEntry(gpt, { kind: "handoff", area: "youtube", title: "Draft the thumbnail test" });
    expect(entry).toMatchObject({ assignee: "any", handoff_state: "open" });
    const done = await E.completeHandoff(claude, entry.id, "Done in Drive");
    expect(done.alreadyDone).toBe(false);
    expect(done.entry).toMatchObject({ handoff_state: "done", completed_by: "claude:code", completion_note: "Done in Drive" });
    const again = await E.completeHandoff(gpt, entry.id, "Me too");
    expect(again.alreadyDone).toBe(true);
    expect(again.entry.completion_note).toBe("Done in Drive");
    expect((await E.reopenHandoff(roger, entry.id)).handoff_state).toBe("open");
    const note = await E.saveEntry(claude, { kind: "note", title: "Not a handoff" });
    await expect(E.completeHandoff(claude, note.entry.id)).rejects.toMatchObject({ code: "not_a_handoff" });
  });

  it("archive and restore", async () => {
    const { entry } = await E.saveEntry(claude, { kind: "note", area: "relay", title: "Temporary note" });
    const a = await E.archiveEntry(claude, entry.id, "Wrong");
    expect(a.alreadyArchived).toBe(false);
    expect((await E.archiveEntry(claude, entry.id)).alreadyArchived).toBe(true);
    expect(await E.searchEntries({ area: "relay" })).toHaveLength(0);
    expect(await E.searchEntries({ area: "relay", include_archived: true })).toHaveLength(1);
    expect((await E.restoreEntry(claude, entry.id)).archived_at).toBeNull();
  });

  it("finds entries by ID prefix, words and filters", async () => {
    const { entry } = await E.saveEntry(claude, { kind: "preference", area: "youtube", title: "Scripts open with the hook", body: "First five seconds" });
    await E.saveEntry(gpt, { kind: "handoff", area: "youtube", title: "Film the intro", assignee: "roger" });
    expect((await E.resolveEntry(E.shortId(entry.id))).id).toBe(entry.id);
    await expect(E.resolveEntry("zzzz")).rejects.toMatchObject({ code: "bad_id" });
    await expect(E.resolveEntry("00000000")).rejects.toMatchObject({ code: "not_found" });
    expect((await E.searchEntries({ query: "hook" })).map((e) => e.id)).toEqual([entry.id]);
    expect((await E.searchEntries({ query: "seconds" })).map((e) => e.id)).toEqual([entry.id]);
    expect(await E.searchEntries({ assignee: "roger", open_handoffs_only: true })).toHaveLength(1);
    expect(await E.searchEntries({ author: "claude" })).toHaveLength(1);
    expect((await E.listAreas()).map((a) => a.area)).toContain("youtube");
  });

  it("rate limits writes per assistant, never Roger, and records it for the health check", async () => {
    await admin`insert into relay.rate_limits (bucket, window_start, hits) values ('writes:claude', now(), ${LIMITS.writesPerAssistant.max})`;
    await expect(E.saveEntry(claude, { kind: "note", title: "One too many" })).rejects.toMatchObject({ status: 429, code: "rate_limited" });
    await expect(guardWrite(gpt)).resolves.toBeUndefined();
    await expect(guardWrite(roger)).resolves.toBeUndefined();
    const [beat] = await admin`select detail from relay.heartbeats where name = 'limited:writes'`;
    expect(beat.detail).toEqual({ count: 1 });
    const health = await checkHealth();
    expect(health.warnings.join(" ")).toMatch(/rate limit was reached/);
  });

  it("starts a fresh window once the old one has passed", async () => {
    await admin`insert into relay.rate_limits (bucket, window_start, hits) values ('t:x', now() - interval '2 hours', 999)`;
    const r = await hit("t:x", { max: 5, windowSec: 3600 });
    expect(r).toMatchObject({ ok: true, hits: 1 });
  });

  it("health: reachable, and warns that upkeep and backups have not run", async () => {
    const h = await checkHealth();
    expect(h.checks.database).toBe("ok");
    expect(h.status).not.toBe("down");
    expect(h.warnings.join(" ")).toMatch(/No backup has been taken/);
  });
  it("keeps private areas out of the briefing and default search, but finds them by area", async () => {
    delete process.env.RELAY_PRIVATE_AREAS;
    delete process.env.CEREBRO_PRIVATE_AREAS;
    const church = await E.saveEntry(gpt, { kind: "note", area: "ward-clerk", title: "Bishopric agenda moved to Tuesday" });
    const churchTodo = await E.saveEntry(gpt, { kind: "handoff", area: "ward-clerk", title: "Draft the ward email", assignee: "claude" });
    const biz = await E.saveEntry(gpt, { kind: "note", area: "makado", title: "Makado agenda for Tuesday" });

    const found = await E.searchEntries({ query: "agenda" });
    expect(found.map((e) => e.id)).toEqual([biz.entry.id]);
    const named = await E.searchEntries({ query: "agenda", area: "Ward Clerk" });
    expect(named.map((e) => e.id)).toEqual([church.entry.id]);
    expect((await E.resolveEntry(church.entry.id)).id).toBe(church.entry.id);

    const b = await buildBriefing(claude, { peek: true });
    const ids = [...b.handoffs_for_you, ...b.changes_since_last_check, ...b.recent_possibly_seen, ...b.waiting_on_others].map((e) => e.id);
    expect(ids).toContain(E.shortId(biz.entry.id));
    expect(ids).not.toContain(E.shortId(church.entry.id));
    expect(ids).not.toContain(E.shortId(churchTodo.entry.id));
    expect(b.known_areas.map((a) => a.area)).not.toContain("ward-clerk");
    expect(b.private_areas).toEqual(["ward-clerk"]);
    expect(b.private_open_handoffs).toBe(1);
    const text = renderBriefingText(b);
    expect(text).not.toMatch(/Bishopric|ward email/);
    expect(text).toMatch(/Private, left out of this briefing.*ward-clerk\. 1 open handoff is waiting there/);

    process.env.RELAY_PRIVATE_AREAS = "none";
    try {
      expect((await E.searchEntries({ query: "agenda" })).length).toBe(2);
      const all = await buildBriefing(claude, { peek: true });
      expect(all.handoffs_for_you.map((e) => e.id)).toContain(E.shortId(churchTodo.entry.id));
      expect(renderBriefingText(all)).not.toMatch(/Private, left out/);
    } finally {
      delete process.env.RELAY_PRIVATE_AREAS;
    }
  });
});
