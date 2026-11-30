import { formatWhen } from "@/lib/briefing";
import { loadDashboard } from "@/lib/dashboard";
import { type EntryRow, KINDS } from "@/lib/entries";
import { RelayLogo, YouArt } from "@/lib/art";
import { requireSignedIn } from "@/lib/session";
import { archiveAction, completeAction, quickNoteAction, reopenAction, restoreAction } from "./actions";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/* ---------- Plain language ---------- */

const KIND_LABEL: Record<string, { label: string; plural: string }> = {
  decision: { label: "Decided", plural: "Decisions" },
  fact: { label: "Good to know", plural: "Good to know" },
  preference: { label: "How you like it", plural: "How you like things" },
  status: { label: "Project update", plural: "Project updates" },
  handoff: { label: "To do", plural: "To dos" },
  note: { label: "Note", plural: "Notes" },
};

/** On this page the assistants are named by their app, not their nickname. */
function source(author: string): { name: string; cls: "gpt" | "claude" | "you" | "sys" } {
  if (author === "chatgpt") return { name: "ChatGPT", cls: "gpt" };
  if (author === "claude") return { name: "Claude", cls: "claude" };
  if (author === "roger") return { name: "You", cls: "you" };
  return { name: "Relay", cls: "sys" };
}
const actorName = (actor: string | null) => (actor ? source(actor.split(":")[0]).name : "someone");
const assigneeName = (a: string | null) => (a === "claude" ? "Claude" : a === "chatgpt" ? "ChatGPT" : a === "roger" ? "you" : "either one");

function ago(d: Date | string | null): string {
  if (!d) return "never";
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.round(h / 24);
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return formatWhen(d);
}

function projectName(raw: string | null | undefined): string {
  const area = String(raw ?? "general");
  const special: Record<string, string> = { general: "General", youtube: "YouTube", "brand-deals": "Brand deals", warmread: "WarmRead", apps: "All apps" };
  if (special[area]) return special[area];
  return area.split("-").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

/* ---------- Small pieces ---------- */

function Logo({ service, size = 40 }: { service: "gpt" | "claude" | "you" | "sys"; size?: number }) {
  if (service === "you")
    return (
      <span className="logo-dot you" style={{ width: size, height: size }}>
        <YouArt size={size} />
      </span>
    );
  if (service === "sys")
    return (
      <span className="logo-dot" style={{ width: size, height: size }}>
        <RelayLogo size={size} />
      </span>
    );
  const src = service === "gpt" ? "/brands/chatgpt.webp" : "/brands/claude.png";
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="logo-dot" src={src} alt={service === "gpt" ? "ChatGPT" : "Claude"} width={size} height={size} />;
}

const Hidden = ({ name, value }: { name: string; value: string }) => <input type="hidden" name={name} value={value} />;

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
const ICONS = {
  home: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  plug: "M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5",
  chart: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  todo: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21a2 2 0 0 0 4 0",
  out: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  arrow: "M7 17L17 7M8 7h9v9",
};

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
    limit: Math.min(500, Math.max(25, Number(one(sp.limit)) || 25)),
  };
  const data = await loadDashboard(filters);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries({ q: filters.q, kind: filters.kind, area: filters.area, author: filters.author })) if (v) qs.set(k, v);
  if (filters.archived) qs.set("archived", "1");
  const ret = "/" + (qs.toString() ? `?${qs}` : "");
  const link = (changes: Record<string, string | undefined>, hash = "") => {
    const p = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(changes)) (v ? p.set(k, v) : p.delete(k));
    const s = p.toString();
    return (s ? `/?${s}` : "/") + hash;
  };
  const more = new URLSearchParams(qs);
  more.set("limit", String(filters.limit + 25));

  const saved = one(sp.saved);
  const error = one(sp.error);
  const filtered = !!(filters.q || filters.kind || filters.area || filters.author || filters.archived);

  const SIDES = [
    {
      reader: "chatgpt:jarvis",
      service: "gpt" as const,
      name: "ChatGPT",
      fix: "Start a work chat in ChatGPT. If this stays red, check the Relay plugin under Plugins.",
    },
    {
      reader: "claude:app",
      service: "claude" as const,
      name: "Claude",
      fix: "Start a new chat in the Claude app and ask \"What's new in Relay?\". If this stays red, re-add the Relay connector.",
    },
    { reader: "claude:code", service: "claude" as const, name: "Claude Code", fix: "Start a new Claude Code session. It checks in by itself." },
  ];
  const sides = SIDES.map((s) => {
    const rec = data.receipts.find((x) => x.reader === s.reader);
    const sv = data.saves.find((x) => x.reader === s.reader);
    const last = rec?.last_checked_at ?? null;
    const hours = last ? (Date.now() - new Date(last).getTime()) / 3.6e6 : Infinity;
    const state: "live" | "quiet" | "off" = !last ? "off" : hours < 72 ? "live" : "quiet";
    return { ...s, last, reads: rec?.check_count ?? 0, saves: sv?.n ?? 0, state };
  });
  const liveCount = sides.filter((s) => s.state === "live").length;
  const STATE_WORD = { live: "Connected", quiet: "Quiet", off: "Not connected" } as const;

  return (
    <main className="wrap">
      <header className="hero">
        <div className="brand">
          <RelayLogo size={60} />
          <div>
            <h1>Relay</h1>
            <p className="lede">The shared notebook that keeps ChatGPT and Claude on the same page.</p>
          </div>
        </div>
        <form method="post" action="/api/auth/logout">
          <button className="ghost" type="submit">
            Sign out
          </button>
        </form>
      </header>

      <p className="explain">
        When you tell one of them something important, it writes it here, and the other reads it before your next chat. <b>You don&apos;t need to do
        anything here.</b> Peek in to see what they know, tick off a to do, or hide something that&apos;s wrong.
      </p>

      <section className="card" id="connections">
        <div className="card-head">
          <h2>Are they connected?</h2>
          <span className={`verdict ${liveCount === 3 ? "all" : liveCount === 0 ? "none" : "some"}`}>
            <b>{liveCount}</b> of 3 connected
          </span>
        </div>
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
                  <g key={s.reader} className={`w ${s.state}`}>
                    <path className="w-base" d={d} vectorEffect="non-scaling-stroke" />
                    <path className="w-flow" d={d} vectorEffect="non-scaling-stroke" />
                  </g>
                );
              })}
            </svg>
            {sides.map((s, i) => (s.state === "off" ? <span key={s.reader} className="break" style={{ left: `${[34, 50, 66][i]}%` }} /> : null))}
          </div>
          <div className="ends">
            {sides.map((s) => (
              <div className={`end ${s.state}`} key={s.reader}>
                <Logo service={s.service} size={56} />
                <b>{s.name}</b>
                <span className={`chip-state ${s.state}`}>
                  <i aria-hidden>{s.state === "live" ? "✓" : s.state === "off" ? "✕" : "!"}</i>
                  {STATE_WORD[s.state]}
                </span>
                <span className="end-meta">
                  {s.state === "off" ? s.fix : `Checked in ${ago(s.last)} · read ${s.reads} time${s.reads === 1 ? "" : "s"} · saved ${s.saves}`}
                </span>
              </div>
            ))}
          </div>
        </div>
        <p className="foot-note">A moving green line means connected (it read the notebook in the last 3 days). Amber means quiet. Red means not connected.</p>
      </section>

      <section className="card" id="waiting">
        <div className="card-head">
          <h2>Waiting on someone</h2>
        </div>
        {data.openHandoffs.length === 0 ? (
          <p className="empty">Nothing waiting. When one passes work to the other, it shows up here until it&apos;s done.</p>
        ) : (
          data.openHandoffs.map((e) => (
            <div className="wait" key={e.id}>
              <div className="wait-who">
                <Logo service={source(e.author).cls} size={38} />
                <span>→</span>
                <Logo service={e.assignee === "chatgpt" ? "gpt" : e.assignee === "claude" ? "claude" : "you"} size={38} />
              </div>
              <div className="wait-main">
                <span className="muted small">
                  {source(e.author).name} asked {assigneeName(e.assignee)}, {ago(e.created_at)}
                </span>
                <b>{e.title}</b>
                {e.body ? <span className="small clip2">{e.body}</span> : null}
                <form action={completeAction} className="wait-done">
                  <Hidden name="id" value={e.id} />
                  <Hidden name="return" value={ret} />
                  <input name="note" placeholder="What happened? (optional)" />
                  <button type="submit">Mark done</button>
                </form>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="compose">
        {saved ? <div className="notice ok">{saved === "duplicate" ? "They already know that." : "Saved. Both will see it in their next chat."}</div> : null}
        {error ? <div className="notice err">{error}</div> : null}
        <form action={quickNoteAction}>
          <Hidden name="return" value={ret} />
          <div className="compose-tabs">
            <label>
              <input type="radio" name="mode" value="note" defaultChecked />
              <span>Remember</span>
            </label>
            <label>
              <input type="radio" name="mode" value="todo" />
              <span>To do</span>
            </label>
          </div>
          <p className="compose-lede">Tell both of them something</p>
          <textarea name="text" required maxLength={20000} placeholder="I'm off the week of Dec 22, don't schedule anything." />
          <div className="who">
            <span>For</span>
            <label>
              <input type="radio" name="for" value="chatgpt" />
              <b>ChatGPT</b>
            </label>
            <label>
              <input type="radio" name="for" value="claude" />
              <b>Claude</b>
            </label>
            <label>
              <input type="radio" name="for" value="any" defaultChecked />
              <b>Either</b>
            </label>
          </div>
          <div className="compose-row">
            <input className="proj" name="area" list="areas" placeholder="Project (optional)" />
            <datalist id="areas">
              {data.areas.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
            <button type="reset" className="outline">
              Reset
            </button>
            <button type="submit" className="dark">
              Save for both
            </button>
          </div>
        </form>
      </section>

      {data.statuses.length ? (
        <section className="card">
          <div className="card-head">
            <h2>Where your projects stand</h2>
          </div>
          <div className="projects">
            {data.statuses.map((s) => (
              <a className="project" key={s.id} href={link({ area: s.area }, "#memory")}>
                <span className="proj-badge">{projectName(s.area).slice(0, 1)}</span>
                <b>{projectName(s.area)}</b>
                <span className="small">{s.title}</span>
                <span className="muted small">
                  {source(s.author).name}, {ago(s.created_at)}
                </span>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <section className="card" id="memory">
        <div className="card-head">
          <h2>{filters.archived ? "Hidden items" : "What they remember"}</h2>
          <form className="search" method="get" action="/#memory">
            <Icon d={ICONS.search} />
            <input name="q" placeholder="Search" defaultValue={filters.q} />
          </form>
        </div>
        <div className="chips">
          <a className={`chip${!filters.kind ? " on" : ""}`} href={link({ kind: undefined }, "#memory")}>
            All
          </a>
          {KINDS.map((k) => (
            <a key={k} className={`chip${filters.kind === k ? " on" : ""}`} href={link({ kind: k }, "#memory")}>
              {KIND_LABEL[k].plural}
            </a>
          ))}
        </div>
        {data.areas.length > 1 ? (
          <div className="chips soft">
            <a className={`chip${!filters.area ? " on" : ""}`} href={link({ area: undefined }, "#memory")}>
              All projects
            </a>
            {data.areas.map((a) => (
              <a key={a} className={`chip${filters.area === a ? " on" : ""}`} href={link({ area: a }, "#memory")}>
                {projectName(a)}
              </a>
            ))}
          </div>
        ) : null}
        {filtered ? (
          <p className="muted small">
            {data.total} found · <a className="lime" href="/#memory">Show everything</a>
          </p>
        ) : null}
        <div className="table">
          <div className="tr th">
            <span>What</span>
            <span>Type</span>
            <span>Saved by</span>
            <span>When</span>
            <span>Project</span>
            <span />
          </div>
          {data.entries.length === 0 ? (
            <p className="empty">{filtered ? "Nothing matches that." : "Nothing saved yet."}</p>
          ) : (
            data.entries.map((e) => <Row key={e.id} e={e} ret={ret} />)
          )}
        </div>
        <div className="table-foot">
          {data.total > data.entries.length ? (
            <a className="lime" href={`/?${more}#memory`}>
              See more ({data.total - data.entries.length} left)
            </a>
          ) : (
            <span />
          )}
          <span className="muted small">
            {data.counts.active} remembered
            {data.counts.archived ? (
              <>
                {" · "}
                <a className="lime" href={filters.archived ? "/#memory" : "/?archived=1#memory"}>
                  {filters.archived ? "back to everything" : `${data.counts.archived} hidden`}
                </a>
              </>
            ) : null}
            {" · "}Nightly tidy up {data.upkeep ? ago(data.upkeep.ran_at) : "runs at 2 AM"}
          </span>
        </div>
      </section>
    </main>
  );
}

function Row({ e, ret }: { e: EntryRow; ret: string }) {
  const src = source(e.author);
  const k = KIND_LABEL[e.kind] ?? KIND_LABEL.note;
  return (
    <div className={`tr${e.archived_at ? " dim" : ""}`}>
      <span className="what">
        <Logo service={src.cls} size={34} />
        <span>
          <b>{e.title}</b>
          {e.body ? <span className="muted small clip">{e.body}</span> : null}
          {e.completed_at ? (
            <span className="done small">
              Done by {actorName(e.completed_by)} {ago(e.completed_at)}
              {e.completion_note ? `: ${e.completion_note}` : ""}
            </span>
          ) : null}
        </span>
      </span>
      <span>
        <span className={`tag tag-${e.kind}`}>{e.kind === "handoff" && e.handoff_state === "done" ? "Done" : k.label}</span>
      </span>
      <span className={`by ${src.cls}`}>{src.name}</span>
      <span className="muted">{ago(e.created_at)}</span>
      <span className="muted">{projectName(e.area)}</span>
      <details className="menu">
        <summary aria-label="More">•••</summary>
        <div className="menu-pop">
          {e.kind === "handoff" && e.handoff_state === "done" && !e.archived_at ? (
            <form action={reopenAction}>
              <Hidden name="id" value={e.id} />
              <Hidden name="return" value={ret} />
              <button type="submit">Not actually done</button>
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
              <button type="submit">Hide, it's wrong or old</button>
            </form>
          )}
        </div>
      </details>
    </div>
  );
}
