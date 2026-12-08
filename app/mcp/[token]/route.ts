import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { assistantForToken, makeActor } from "@/lib/auth";
import { json } from "@/lib/http";
import { badTokenResponse } from "@/lib/limits";
import { buildMcpServer } from "@/lib/mcp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ token: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const assistant = assistantForToken(decodeURIComponent(token));
  const peek = await req.clone().json().catch(() => null);
  const methods = (Array.isArray(peek) ? peek : [peek]).map((m) => m?.method ?? "?").join(",");
  console.log(
    `mcp POST ${assistant ? `ok ${assistant}` : `BAD TOKEN (len ${token.length})`} method=${methods} surface=${new URL(req.url).searchParams.get("surface") ?? "-"} auth=${req.headers.get("authorization") ? "yes" : "no"} accept=${req.headers.get("accept") ?? "-"} ua=${(req.headers.get("user-agent") ?? "-").slice(0, 60)}`,
  );
  if (!assistant) {
    return badTokenResponse(req, () =>
      json({ jsonrpc: "2.0", error: { code: -32001, message: "Invalid Cerebro token in the connector URL." }, id: null }, 401),
    );
  }
  const actor = makeActor(assistant, new URL(req.url).searchParams.get("surface"));
  const server = buildMcpServer(actor);
  // Stateless: a fresh server and transport per request, which suits serverless.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    void server.close().catch(() => {});
  }
}

function notAllowed(req: Request) {
  console.log(`mcp ${req.method} -> 405 ua=${(req.headers.get("user-agent") ?? "-").slice(0, 60)}`);
  return json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Cerebro's MCP endpoint takes POST." }, id: null }, 405, {
    allow: "POST",
  });
}

export const GET = (req: Request) => notAllowed(req);
export const DELETE = (req: Request) => notAllowed(req);
