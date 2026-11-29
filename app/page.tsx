import { formatWhen } from "@/lib/briefing";
import { loadDashboard } from "@/lib/dashboard";
import { type EntryRow, KINDS } from "@/lib/entries";
import { CodyArt, JarvisArt, RelayLogo, ServiceBadge, YouArt } from "@/lib/art";
import { requireSignedIn } from "@/lib/session";
import { archiveAction, completeAction, quickNoteAction, reopenAction, restoreAction } from "./actions";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/* ---------- Plain language labels ---------- */

const KIND_LABEL: Record<string, { label: string; plural: string; hint: string }> = {
  decision: { label: "Decided", plural: "Decisions", hint: "Something you settled on" },
  fact: { label: "Good to know", plural: "Good to know", hint: "A fact worth remembering" },
  preference: { label: "How you like it", plural: "How you like things", hint: "Your standing rules" },
  status: { label: "Project update", plural: "Project updates", hint: "Where a project stands" },
  handoff: { label: "To do", plural: "To dos", hint: "Work passed from one to the other" },
  note: { label: "Note", plural: "Notes", hint: "Anything else" },
};

function who(author: string): { name: string; cls: string; initials: string } {
  if (author === "chatgpt") return { name: "Jarvis", cls: "jarvis", initials: "J" };
  if (author === "claude") return { name: "Cody", cls: "cody", initials: "C" };
  if (author === "roger") return { name: "You", cls: "you", initials: "R" };
  return { name: "Nightly tidy up", cls: "sys", initials: "·" };
}

function whoFromActor(actor: string | null): string {
  if (!actor) return "someone";
  return who(actor.split(":")[0]).name;
}

function assigneeName(a: string | null): string {
  if (a === "claude") return "Cody";
  if (a === "chatgpt") return "Jarvis";
  if (a === "roger") return "you";
  return "either of them";
}

function ago(d: Date | string | null): string {
  if (!d) return "never";
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const days = Math.round(h / 24);
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return formatWhen(d);
}

function projectName(raw: string | null | undefined): string {
  const area = String(raw ?? "general");
  const special: Record<string, string> = { general: "General", youtube: "YouTube", "brand-deals": "Brand deals", warmread: "WarmRead" };
  if (special[area]) return special[area];
  return area
    .split("-")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/* ---------- Pieces ---------- */

function Avatar({ author, size = "md" }: { author: string; size?: "md" | "lg" | "xl" }) {
  const px = size === "xl" ? 150 : size === "lg" ? 64 : 44;
  const art =
    author === "chatgpt" ? <JarvisArt size={px} /> : author === "claude" ? <CodyArt size={px} /> : author === "roger" ? <YouArt size={px} /> : <RelayLogo size={px} />;
  const svc = author === "chatgpt" ? "chatgpt" : author === "claude" ? "claude" : null;
  return (
    <span className={`avatar ${size}`}>
      {art}
      {svc ? <ServiceBadge service={svc} size={size === "xl" ? 40 : size === "lg" ? 24 : 18} /> : null}
    </span>
  );
}

function Hidden({ name, value }: { name: string; value: string }) {
  return <input type="hidden" name={name} value={value} />;
}

function Card({ e, ret }: { e: EntryRow; ret: string }) {
  const w = who(e.author);
  const k = KIND_LABEL[e.kind] ?? KIND_LABEL.note;
  return (
    <article className={`card${e.archived_at ? " hidden-item" : ""}`}>
      <Avatar author={e.author} />
      <div className="card-main">
        <div className="card-top">
          <span className={`tag tag-${e.kind}`}>{k.label}</span>
          <a className="tag project" href={`/?area=${encodeURIComponent(e.area)}`}>
            {projectName(e.area)}
          </a>
          {e.kind === "handoff" ? (
            <span className={`tag ${e.handoff_state === "done" ? "tag-done" : "tag-open"}`}>
              {e.handoff_state === "done" ? "Done" : `For ${assigneeName(e.assignee)}`}
            </span>
          ) : null}
        </div>
        <h3>{e.title}</h3>
        {e.body ? <p className="card-body">{e.body}</p> : null}
        {e.completed_at ? (
          <p className="done-note">
            Finished by {whoFromActor(e.completed_by)} {ago(e.completed_at)}
            {e.completion_note ? `: "${e.completion_note}"` : ""}
          </p>
        ) : null}
        <p className="byline">
          <b className={w.cls}>{w.name}</b> saved this {ago(e.created_at)}
          {e.archived_at ? ` · hidden ${ago(e.archived_at)}${e.archive_reason ? ` (${e.archive_reason})` : ""}` : ""}
        </p>
        <details className="fix">
          <summary>Something wrong?</summary>
          <div className="fix-row">
            {e.kind === "handoff" && e.handoff_state === "done" && !e.archived_at ? (
              <form action={reopenAction}>
                <Hidden name="id" value={e.id} />
                <Hidden name="return" value={ret} />
                <button type="submit">It's not actually done</button>
              </form>
            ) : null}
            {e.archived_at ? (
              <form action={restoreAction}>
                <Hidden name="id" value={e.id} />
                <Hidden name="return" value={ret} />
                <button type="submit">Bring it back</button>
              </form>
            ) : (
              <form action={archiveAction}>
                <Hidden name="id" value={e.id} />
                <Hidden name="return" value={ret} />
                <button type="submit">Hide this, it's wrong or old</button>
              </form>
            )}
            <span className="muted">Hidden items stop showing up for both assistants. You can bring them back any time.</span>
          </div>
        </details>
      </div>
    </article>
  );
}

function TodoCard({ e, ret }: { e: EntryRow; ret: string }) {
  return (
    <article className="todo">
      <div className="todo-who">
        <Avatar author={e.author} size="lg" />
        <span className="arrow" aria-hidden>
          →
        </span>
        <Avatar author={e.assignee === "chatgpt" ? "chatgpt" : e.assignee === "claude" ? "claude" : "roger"} size="lg" />
      </div>
      <div className="todo-main">
        <p className="todo-line">
          <b>{who(e.author).name}</b> asked <b>{assigneeName(e.assignee)}</b> {ago(e.created_at)}:
        </p>
        <h3>{e.title}</h3>
        {e.body ? <p className="card-body">{e.body}</p> : null}
        {e.stale_since ? <p className="stale">This has been waiting a while. Mention it in your next chat to nudge it along.</p> : null}
        <form className="todo-done" action={completeAction}>
          <Hidden name="id" value={e.id} />
          <Hidden name="return" value={ret} />
          <input name="note" placeholder="What happened? (optional)" />
          <button className="primary" type="submit">
            Mark it done
          </button>
        </form>
      </div>
    </article>
  );
}

/* ---------- Page ---------- */

export default async function Dashboard({ searchParams }: { searchParams: Promise<SP> }) {
  await requireSignedIn();
  const sp = await searchParams;
  const filters = {
    q: one(sp.q),
    kind: one(sp.kind),
    area: one(sp.area),
    author: one(sp.author),
    archived: one(sp.archived) === "1",
    limit: Math.min(500, Math.max(25, Number(one(sp.limit)) || 50)),
  };
  const data = await loadDashboard(filters);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries({ q: filters.q, kind: filters.kind, area: filters.area, author: filters.author })) if (v) qs.set(k, v);
  if (filters.archived) qs.set("archived", "1");
  const ret = "/" + (qs.toString() ? `?${qs}` : "");
  const more = new URLSearchParams(qs);
  more.set("limit", String(filters.limit + 50));
  const link = (changes: Record<string, string | undefined>) => {
    const p = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(changes)) (v ? p.set(k, v) : p.delete(k));
    const s = p.toString();
    return s ? `/?${s}` : "/";
  };

  const saved = one(sp.saved);
  const error = one(sp.error);
  const filtered = !!(filters.q || filters.kind || filters.area || filters.author || filters.archived);

  const receipt = (r: string) => data.receipts.find((x) => x.reader === r)?.last_checked_at ?? null;
  const sides = [
    {
      reader: "chatgpt:jarvis",
      author: "chatgpt",
      name: "Jarvis",
      where: "ChatGPT",
      fix: "Open ChatGPT and start a work chat in the Jarvis project. If it still says not connected, check that the Jarvis Relay plugin is installed under Plugins.",
    },
    {
      reader: "claude:app",
      author: "claude",
      name: "Cody",
      where: "Claude app",
      fix: "Start a new chat in the Claude app and ask \"What's new in Relay?\". If it still says not connected, check the Relay connector under Settings, Plugins.",
    },
    {
      reader: "claude:code",
      author: "claude",
      name: "Cody",
      where: "Claude Code",
      fix: "Start a new Claude Code session. The briefing loads by itself at the top.",
    },
  ].map((s) => {
    const rec = data.receipts.find((x) => x.reader === s.reader);
    const sv = data.saves.find((x) => x.reader === s.reader);
    const last = rec?.last_checked_at ?? null;
    const hours = last ? (Date.now() - new Date(last).getTime()) / 3.6e6 : Infinity;
    const state: "live" | "quiet" | "off" = !last ? "off" : hours < 24 * 3 ? "live" : "quiet";
    return { ...s, last, reads: rec?.check_count ?? 0, saves: sv?.n ?? 0, lastSave: sv?.last ?? null, state };
  });
  const liveCount = sides.filter((s) => s.state === "live").length;
  const STATE_WORD = { live: "Connected", quiet: "Connected, but quiet", off: "Not connected yet" } as const;

  return (
    <main className="wrap">
      <header className="hero">
        <div className="brand">
          <RelayLogo size={64} />
          <div>
          <h1>Relay</h1>
          <p className="lede">
            The shared notebook that keeps <b className="jarvis">Jarvis</b> and <b className="cody">Cody</b> on the same page.
          </p>
          </div>
        </div>
        <form method="post" action="/api/auth/logout">
          <button className="ghost" type="submit">
            Sign out
          </button>
        </form>
      </header>

      <section className="explain">
        <div className="flow" aria-label="How Relay works">
          <div className="node">
            <Avatar author="chatgpt" size="xl" />
            <b className="jarvis">Jarvis</b>
            <span>in ChatGPT</span>
            <span className="role">Your business assistant: plans, brand deals, scripts</span>
          </div>
          <div className="pipe" aria-hidden>
            <svg viewBox="0 0 120 60" width="120" height="60">
              <path d="M6 20h96" stroke="var(--jarvis)" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 8" />
              <path d="M96 13l9 7-9 7" fill="none" stroke="var(--jarvis)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M114 42H18" stroke="var(--cody)" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 8" />
              <path d="M24 35l-9 7 9 7" fill="none" stroke="var(--cody)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="node">
            <span className="book">
              <RelayLogo size={110} />
            </span>
            <b>Relay</b>
            <span>the shared notebook</span>
            <span className="role">Both write here, both read here</span>
          </div>
          <div className="pipe" aria-hidden>
            <svg viewBox="0 0 120 60" width="120" height="60">
              <path d="M114 20H18" stroke="var(--jarvis)" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 8" />
              <path d="M24 13l-9 7 9 7" fill="none" stroke="var(--jarvis)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M6 42h96" stroke="var(--cody)" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 8" />
              <path d="M96 35l9 7-9 7" fill="none" stroke="var(--cody)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="node">
            <Avatar author="claude" size="xl" />
            <b className="cody">Cody</b>
            <span>in Claude and Claude Code</span>
            <span className="role">Your builder: code, apps, video edits, long writing</span>
          </div>
        </div>
        <div className="explain-text">
          <h2>What is this page?</h2>
          <p>
            When you tell one assistant something important, it writes it here. The other one reads it before your next chat, so you never
            have to repeat yourself.
          </p>
          <p className="muted">
            <b>You don't need to do anything here.</b> Peek in when you're curious what they know, tick off a to do, or hide something that's
            wrong.
          </p>
        </div>
      </section>

      <section className="block">
        <h2>Are they connected?</h2>
        <p className={`verdict ${liveCount === 3 ? "all" : liveCount === 0 ? "none" : "some"}`}>
          {liveCount === 3
            ? "Yes. All three are plugged into the notebook."
            : liveCount === 0
              ? "Not yet. None of them has checked in recently."
              : `${liveCount} of 3 are plugged in. The red one below hasn't checked in yet.`}
        </p>
        <div className="wiring">
          <div className="hub">
            <RelayLogo size={72} />
            <b>Relay notebook</b>
          </div>
          <div className="wires" aria-hidden>
            <svg viewBox="0 0 300 90" preserveAspectRatio="none">
              {sides.map((s, i) => {
                const x = [50, 150, 250][i];
                const d = `M150 0 C150 45, ${x} 40, ${x} 90`;
                return (
                  <g key={s.reader} className={`w ${s.state} ${s.author === "chatgpt" ? "jarvis" : "cody"}`}>
                    <path className="w-base" d={d} vectorEffect="non-scaling-stroke" />
                    <path className="w-flow" d={d} vectorEffect="non-scaling-stroke" />
                  </g>
                );
              })}
            </svg>
            {sides.map((s, i) =>
              s.state === "off" ? <span key={s.reader} className="break" style={{ left: `${[34, 50, 66][i]}%` }} /> : null,
            )}
          </div>
          <div className="spokes">
            {sides.map((s) => (
              <div className={`spoke ${s.state} ${s.author === "chatgpt" ? "jarvis" : "cody"}`} key={s.reader}>
                <div className="wire" aria-hidden />
                <div className="spoke-card">
                  <Avatar author={s.author} size="lg" />
                  <b>
                    {s.name} <span className="muted">in {s.where}</span>
                  </b>
                  <span className={`pill-state ${s.state}`}>
                    <i aria-hidden>{s.state === "live" ? "✓" : s.state === "off" ? "✕" : "!"}</i>
                    {STATE_WORD[s.state]}
                  </span>
                  {s.state === "off" ? (
                    <p className="how">{s.fix}</p>
                  ) : (
                    <ul className="facts">
                      <li>
                        Last read the notebook <b>{ago(s.last)}</b>
                      </li>
                      <li>
                        Read it <b>{s.reads}</b> time{s.reads === 1 ? "" : "s"} so far
                      </li>
                      <li>
                        Saved <b>{s.saves}</b> thing{s.saves === 1 ? "" : "s"}
                        {s.lastSave ? `, last ${ago(s.lastSave)}` : ""}
                      </li>
                    </ul>
                  )}
                  {s.state === "quiet" ? <p className="how">It hasn't read the notebook in a few days. That's normal if you haven't chatted there. {s.fix}</p> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="muted small">
          A glowing moving line with a green check means connected (it read the notebook in the last 3 days). Amber means quiet for a few days. A red broken line means it has not connected yet. Each one reads it by itself at the start of your work chats.
        </p>
      </section>

      <section className="block">
        <h2>Waiting on someone</h2>
        {data.openHandoffs.length === 0 ? (
          <div className="empty-card">Nothing waiting. When one assistant passes work to the other, it shows up here until it's done.</div>
        ) : (
          data.openHandoffs.map((e) => <TodoCard key={e.id} e={e} ret={ret} />)
        )}
      </section>

      <section className="block">
        <h2>Tell both of them something</h2>
        {saved ? (
          <div className="notice ok">{saved === "duplicate" ? "They already know that." : "Saved. Both assistants will see it in their next chat."}</div>
        ) : null}
        {error ? <div className="notice err">{error}</div> : null}
        <form className="quick" action={quickNoteAction}>
          <Hidden name="return" value={ret} />
          <textarea name="text" required maxLength={20000} placeholder="For example: I'm taking the week of Dec 22 off, don't schedule anything." />
          <div className="quick-row">
            <label>
              Is this a to do?
              <select name="for" defaultValue="none">
                <option value="none">No, just remember it</option>
                <option value="chatgpt">Yes, for Jarvis</option>
                <option value="claude">Yes, for Cody</option>
                <option value="any">Yes, for either</option>
              </select>
            </label>
            <label>
              Project (optional)
              <input name="area" list="areas" placeholder="Makado, YouTube, Gratefold" />
              <datalist id="areas">
                {data.areas.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </label>
            <button className="primary" type="submit">
              Save for both
            </button>
          </div>
        </form>
      </section>

      {data.statuses.length ? (
        <section className="block">
          <h2>Where your projects stand</h2>
          <div className="projects">
            {data.statuses.map((s) => (
              <a className="project-card" key={s.id} href={`/?area=${encodeURIComponent(s.area)}`}>
                <span className="project-name">{projectName(s.area)}</span>
                <b>{s.title}</b>
                {s.body ? <span className="small">{s.body.length > 180 ? s.body.slice(0, 180) + "…" : s.body}</span> : null}
                <span className="muted small">
                  {who(s.author).name}, {ago(s.created_at)}
                </span>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <section className="block">
        <h2>{filters.archived ? "Hidden items" : "What they remember"}</h2>
        <p className="muted small" style={{ marginTop: -4 }}>
          Newest first. Everything here is shared by both assistants.
        </p>

        <form className="search" method="get" action="/">
          {filters.kind ? <Hidden name="kind" value={filters.kind} /> : null}
          {filters.area ? <Hidden name="area" value={filters.area} /> : null}
          {filters.archived ? <Hidden name="archived" value="1" /> : null}
          <input name="q" placeholder="Search the notebook" defaultValue={filters.q} />
          <button type="submit">Search</button>
        </form>

        <div className="chips">
          <a className={`chip${!filters.kind ? " on" : ""}`} href={link({ kind: undefined })}>
            Everything
          </a>
          {KINDS.map((k) => (
            <a key={k} className={`chip${filters.kind === k ? " on" : ""}`} href={link({ kind: k })} title={KIND_LABEL[k].hint}>
              {KIND_LABEL[k].plural}
            </a>
          ))}
        </div>
        {data.areas.length > 1 ? (
          <div className="chips">
            <a className={`chip soft${!filters.area ? " on" : ""}`} href={link({ area: undefined })}>
              All projects
            </a>
            {data.areas.map((a) => (
              <a key={a} className={`chip soft${filters.area === a ? " on" : ""}`} href={link({ area: a })}>
                {projectName(a)}
              </a>
            ))}
          </div>
        ) : null}

        {filtered ? (
          <p className="small muted">
            {data.total} found · <a href="/">Show everything</a>
          </p>
        ) : null}

        {data.entries.length === 0 ? (
          <div className="empty-card">{filtered ? "Nothing matches that." : "Nothing saved yet. Start a work chat with either assistant and it will fill up."}</div>
        ) : (
          <div className="cards">
            {data.entries.map((e) => (
              <Card key={e.id} e={e} ret={ret} />
            ))}
          </div>
        )}
        {data.total > data.entries.length ? (
          <p>
            <a className="chip" href={`/?${more}`}>
              Show more ({data.total - data.entries.length} left)
            </a>
          </p>
        ) : null}
      </section>

      <footer className="foot">
        <span>
          {data.counts.active} things remembered
          {data.counts.archived ? (
            <>
              {" "}
              · <a href={filters.archived ? "/" : "/?archived=1"}>{filters.archived ? "back to everything" : `${data.counts.archived} hidden`}</a>
            </>
          ) : null}
        </span>
        <span>Nightly tidy up: {data.upkeep ? ago(data.upkeep.ran_at) : "runs tonight at 2 AM"}</span>
      </footer>
    </main>
  );
}
