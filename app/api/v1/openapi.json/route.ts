import { json, publicOrigin } from "@/lib/http";
import { openApiSpec } from "@/lib/openapi";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return json(openApiSpec(publicOrigin(req)), 200, { "access-control-allow-origin": "*" });
}
