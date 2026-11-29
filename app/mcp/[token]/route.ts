import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { assistantForToken, makeActor } from "@/lib/auth";
import { json } from "@/lib/http";
import { buildMcpServer } from "@/lib/mcp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ token: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const assistant = assistantForToken(decodeURIComponent(token));
  if (!assistant) {
    return json({ jsonrpc: "2.0", error: { code: -32001, message: "Invalid Relay token in the connector URL." }, id: null }, 401);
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

function notAllowed() {
  return json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Relay's MCP endpoint takes POST." }, id: null }, 405, {
    allow: "POST",
  });
}

export const GET = notAllowed;
export const DELETE = notAllowed;
