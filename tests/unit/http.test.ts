import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

// No database in unit tests: the wrong-token limiter just lets the request through to its normal answer.
vi.mock("@/lib/limits", () => ({ badTokenResponse: async (_req: Request, fallback: () => Response) => fallback() }));

const { boolParam, handleError, publicOrigin, readJson, withActor } = await import("@/lib/http");
const { RelayError, errorPayload } = await import("@/lib/errors");

describe("errors", () => {
  it("shows a RelayError as is", () => {
    expect(errorPayload(new RelayError(404, "not_found", "No such entry"))).toEqual({
      status: 404,
      body: { ok: false, error: "not_found", message: "No such entry" },
    });
  });

  it("hides unexpected errors behind a plain message", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { status, body } = errorPayload(new Error("password=hunter2 at db.internal"));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("hunter2");
    spy.mockRestore();
  });

  it("turns validation errors into 400 invalid_input", async () => {
    const r = z.object({ title: z.string() }).safeParse({});
    const res = handleError(r.error);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "invalid_input" });
  });
});

describe("readJson", () => {
  const post = (body: string) => new Request("https://cerebro.test/x", { method: "POST", body });
  it("reads objects and treats an empty body as {}", async () => {
    await expect(readJson(post('{"a":1}'))).resolves.toEqual({ a: 1 });
    await expect(readJson(post("  "))).resolves.toEqual({});
  });
  it("refuses arrays and broken JSON", async () => {
    await expect(readJson(post("[1]"))).rejects.toMatchObject({ code: "invalid_json" });
    await expect(readJson(post("{oops"))).rejects.toMatchObject({ code: "invalid_json" });
  });
});

describe("helpers", () => {
  it("parses boolean query values", () => {
    expect(boolParam(null)).toBeUndefined();
    expect(boolParam("")).toBeUndefined();
    expect(boolParam("TRUE")).toBe(true);
    expect(boolParam("0")).toBe(false);
  });

  it("works out the public origin", () => {
    vi.stubEnv("RELAY_PUBLIC_URL", "https://cerebro.example.com/");
    expect(publicOrigin(new Request("http://localhost/x"))).toBe("https://cerebro.example.com");
    vi.stubEnv("RELAY_PUBLIC_URL", "");
    vi.stubEnv("CEREBRO_PUBLIC_URL", "");
    const r = new Request("http://internal/x", { headers: { "x-forwarded-host": "relay.test", "x-forwarded-proto": "https" } });
    expect(publicOrigin(r)).toBe("https://relay.test");
    vi.unstubAllEnvs();
  });
});

describe("withActor", () => {
  it("rejects a wrong token with 401 and runs the handler for a good one", async () => {
    vi.stubEnv("RELAY_CLAUDE_TOKEN", "relay_claude_unit_cccccccccccccccc");
    const handler = withActor(async (_req, actor) => new Response(actor.reader));
    const bad = await handler(new Request("https://cerebro.test/x", { headers: { authorization: "Bearer nope" } }), {});
    expect(bad.status).toBe(401);
    const good = await handler(
      new Request("https://cerebro.test/x?surface=code", { headers: { authorization: "Bearer relay_claude_unit_cccccccccccccccc" } }),
      {},
    );
    expect(await good.text()).toBe("claude:code");
    vi.unstubAllEnvs();
  });

  it("turns a thrown RelayError into its response", async () => {
    vi.stubEnv("RELAY_CHATGPT_TOKEN", "relay_chatgpt_unit_dddddddddddddddd");
    const handler = withActor(async () => {
      throw new RelayError(409, "ambiguous_id", "Use more characters.");
    });
    const res = await handler(new Request("https://cerebro.test/x", { headers: { authorization: "Bearer relay_chatgpt_unit_dddddddddddddddd" } }), {});
    expect(res.status).toBe(409);
    vi.unstubAllEnvs();
  });
});
