import { SESSION_COOKIE } from "@/lib/auth";
import { publicOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return new Response(null, {
    status: 303,
    headers: {
      location: new URL("/login", publicOrigin(req)).toString(),
      "set-cookie": `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
    },
  });
}
