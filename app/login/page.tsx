import { redirect } from "next/navigation";
import { isSignedIn } from "@/lib/session";
import { CerebroLogo } from "@/lib/art";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isSignedIn()) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="login">
      <div className="panel card">
        <CerebroLogo size={64} />
        <h1>Cerebro</h1>
        <p className="muted" style={{ marginTop: 0 }}>
          The shared memory that keeps GPT and Claude in sync. Sign in once and this browser stays signed in for a year.
        </p>
        {error === "locked" ? (
          <div className="notice err" role="alert">Too many tries. Wait 15 minutes, then try again.</div>
        ) : error ? (
          <div className="notice err" role="alert">That password didn&apos;t work.</div>
        ) : null}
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
