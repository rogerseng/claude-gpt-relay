import { ZodError } from "zod";
import { actorFromRequest, type Actor } from "./auth";
import { env } from "./env";
import { RelayError, errorPayload } from "./errors";
import { badTokenResponse } from "./limits";

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function zodMessage(err: ZodError): string {
  return err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
}

export function handleError(err: unknown): Response {
  if (err instanceof ZodError) return json({ ok: false, error: "invalid_input", message: zodMessage(err) }, 400);
  const { status, body } = errorPayload(err);
  return json(body, status);
}

/** Wrap a REST handler that needs an assistant token. */
export function withActor<C>(fn: (req: Request, actor: Actor, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    let actor: Actor;
    try {
      actor = actorFromRequest(req);
    } catch (err) {
      return badTokenResponse(req, () => handleError(err));
    }
    try {
      return await fn(req, actor, ctx);
    } catch (err) {
      return handleError(err);
    }
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (!raw.trim()) return {};
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {}
  throw new RelayError(400, "invalid_json", "The request body must be a JSON object.");
}

export function boolParam(v: string | null): boolean | undefined {
  if (v === null || v === "") return undefined;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

export function publicOrigin(req: Request): string {
  const configured = env("RELAY_PUBLIC_URL");
  if (configured) return configured.replace(/\/+$/, "");
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

