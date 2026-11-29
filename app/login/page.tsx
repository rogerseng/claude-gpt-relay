import { redirect } from "next/navigation";
import { isSignedIn } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isSignedIn()) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="login">
      <div className="panel">
        <h1>Claude GPT Relay</h1>
        <p className="muted small" style={{ marginTop: 0 }}>
          Shared memory for Claude and ChatGPT.
        </p>
        {error ? <div className="notice err">That password didn&apos;t work.</div> : null}
        <form method="post" action="/api/auth/login">
          <div className="field">
            <label htmlFor="password">Dashboard password</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required autoFocus />
          </div>
          <button className="primary" type="submit">
            Sign in
          </button>
        </form>
      </div>
    </main>
  );
}
