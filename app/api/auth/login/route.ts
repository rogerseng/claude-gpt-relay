import { SESSION_COOKIE, checkDashboardPassword, createSessionValue } from "@/lib/auth";
import { publicOrigin } from "@/lib/http";
import { LIMITS, clientKey, hit } from "@/lib/limits";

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
  // Count every attempt, per address and overall, before the password is checked.
  // The overall count only takes attempts the per-address limit let through, so one address can't lock Roger out.
  const mine = await hit(`login:${clientKey(req)}`, LIMITS.loginPerIp);
  if (!mine.ok) return redirectTo(req, "/login?error=locked");
  const all = await hit("login:all", LIMITS.loginAll);
  if (!all.ok) return redirectTo(req, "/login?error=locked");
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
