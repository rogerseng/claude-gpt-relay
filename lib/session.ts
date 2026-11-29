import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionValue } from "./auth";

export async function isSignedIn(): Promise<boolean> {
  const jar = await cookies();
  return verifySessionValue(jar.get(SESSION_COOKIE)?.value);
}

export async function requireSignedIn(): Promise<void> {
  if (!(await isSignedIn())) redirect("/login");
}
