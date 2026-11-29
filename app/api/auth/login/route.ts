import { SESSION_COOKIE, checkDashboardPassword, createSessionValue } from "@/lib/auth";
import { publicOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";

function redirectTo(req: Request, path: string, cookie?: string) {
  const headers = new Headers({ location: new URL(path, publicOrigin(req)).toString(), "cache-control": "no-store" });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== "null" && new URL(origin).host !== new URL(publicOrigin(req)).host) {
    return new Response("Cross-site login blocked.", { status: 403 });
  }
  const form = await req.formData().catch(() => null);
  const password = String(form?.get("password") ?? "");
  if (!checkDashboardPassword(password)) {
    await new Promise((r) => setTimeout(r, 600));
    return redirectTo(req, "/login?error=1");
  }
  const { value, maxAge } = createSessionValue();
  const secure = publicOrigin(req).startsWith("https://") ? "; Secure" : "";
  return redirectTo(req, "/", `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`);
}
