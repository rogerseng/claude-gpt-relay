import { redirect } from "next/navigation";
import { isSignedIn } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isSignedIn()) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="login">
      <div className="panel">
        <h1>Relay</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          The shared notebook that keeps ChatGPT and Claude in sync. Sign in once and this browser stays signed in for a year.
        </p>
        {error ? <div className="notice err">That password didn&apos;t work.</div> : null}
        <form method="post" action="/api/auth/login">
          <div className="field">
            <label htmlFor="password">Password (in 1Password, note "Claude GPT Relay")</label>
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
