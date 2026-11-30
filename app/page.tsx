import { formatWhen } from "@/lib/briefing";
import { loadDashboard } from "@/lib/dashboard";
import { type EntryRow, KINDS } from "@/lib/entries";
import { RelayLogo } from "@/lib/art";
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
      <span className="logo-dot you" style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }}>
        R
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
    limit: Math.min(500, Math.max(25, Number(one(sp.limit)) || 50)),
  };
  const data = await loadDashboard(filters);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries({ q: filters.q, kind: filters.kind, area: filters.area, author: filters.author })) if (v) qs.set(k, v);
  if (filters.archived) qs.set("archived", "1");
  const ret = "/" + (qs.toString() ? `?${qs}` : "");
  const link = (changes: Record<string, string | undefined>) => {
    const p = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(changes)) (v ? p.set(k, v) : p.delete(k));
    const s = p.toString();
    return s ? `/?${s}` : "/";
  };
  const more = new URLSearchParams(qs);
  more.set("limit", String(filters.limit + 50));

  if (one(sp.all) === "1") {
    const q2 = new URLSearchParams(qs);
    q2.set("all", "1");
    const allRet = `/?${q2}`;
    const allLink = (changes: Record<string, string | undefined>) => {
      const p = new URLSearchParams(q2);
      for (const [k, v] of Object.entries(changes)) (v ? p.set(k, v) : p.delete(k));
      return `/?${p}`;
    };
    const allMore = new URLSearchParams(q2);
    allMore.set("limit", String(filters.limit + 50));
    return <AllView data={data} filters={filters} ret={allRet} link={allLink} more={allMore} />;
  }

  const saved = one(sp.saved);
  const error = one(sp.error);
  const filtered = !!(filters.q || filters.kind || filters.area || filters.author || filters.archived);

  const SIDES = [
    { reader: "chatgpt:jarvis", service: "gpt" as const, name: "ChatGPT", fix: "Start a work chat in ChatGPT. Still red? Check the Relay plugin." },
    { reader: "claude:app", service: "claude" as const, name: "Claude", fix: "Start a chat in Claude. Still red? Re-add the Relay connector." },
    { reader: "claude:code", service: "claude" as const, name: "Claude Code", fix: "Start a new Claude Code session." },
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
  const overall = liveCount === 3 ? "all" : liveCount === 0 ? "none" : "some";

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <RelayLogo size={40} />
          <b>Relay</b>
          <span className="bar-sub">Shared memory for ChatGPT and Claude</span>
        </div>
        <div className="bar-right">
          <span className={`status ${overall}`}>
            <i />
            {liveCount === 3 ? "All systems connected" : `${liveCount} of 3 connected`}
          </span>
          <form method="post" action="/api/auth/logout">
            <button className="btn ghost" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </header>

      <div className="grid">
        <section className="card conn">
          <div className="card-head">
            <h2>Connections</h2>
            <span className="hint">Moving green line: connected · Red: not connected</span>
          </div>
          <div className="wiring">
            <div className="hub">
              <RelayLogo size={58} />
            </div>
            <div className="wires" aria-hidden>
              <svg viewBox="0 0 300 60" preserveAspectRatio="none">
                {[...sides.map((s, i) => ({ s, i }))]
                  .sort((a, b) => (a.s.state === "off" ? 0 : 1) - (b.s.state === "off" ? 0 : 1))
                  .map(({ s, i }) => {
                    const x = [50, 150, 250][i];
                    const d = x === 150 ? "M150 0 V60" : `M150 0 V26 H${x} V60`;
                    return (
                      <g key={s.reader} className={`w ${s.state}`}>
                        <path className="w-base" d={d} vectorEffect="non-scaling-stroke" />
                        <path className="w-flow" d={d} vectorEffect="non-scaling-stroke" />
                      </g>
                    );
                  })}
              </svg>
              {sides.map((s, i) => (s.state === "off" ? <span key={s.reader} className="break" style={{ left: `${[100 / 6, 50, 500 / 6][i]}%`, top: "72%" }} /> : null))}
            </div>
            <div className="ends">
              {sides.map((s) => (
                <div className={`end ${s.state}`} key={s.reader}>
                  <div className="end-top">
                    <Logo service={s.service} size={40} />
                    <div className="end-name">
                      <b>{s.name}</b>
                      <span className={`pill ${s.state}`}>
                        <i />
                        {STATE_WORD[s.state]}
                      </span>
                    </div>
                  </div>
                  <span className="end-meta">{s.state === "off" ? s.fix : `Checked in ${ago(s.last)}`}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="card compose">
          <form action={quickNoteAction}>
            <Hidden name="return" value={ret} />
            <div className="card-head">
              <h2>Tell both of them</h2>
              <div className="seg">
                <label>
                  <input type="radio" name="mode" value="note" defaultChecked />
                  <span>Remember</span>
                </label>
                <label>
                  <input type="radio" name="mode" value="todo" />
                  <span>To do</span>
                </label>
              </div>
            </div>
            {saved ? <div className="notice ok">{saved === "duplicate" ? "They already know that." : "Saved. Both will see it next chat."}</div> : null}
            {error ? <div className="notice err">{error}</div> : null}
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
              <input name="area" list="areas" placeholder="Project (optional)" />
              <datalist id="areas">
                {data.areas.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
              <button type="submit" className="btn primary">
                Save for both
              </button>
            </div>
          </form>
        </section>

        <section className="card memory" id="memory">
          <div className="card-head">
            <h2>Latest saved</h2>
            <a className="see-all" href="/?all=1">
              See everything ({data.counts.active})
            </a>
          </div>
          <div className="scroll">
            {data.entries.length === 0 ? <p className="empty">Nothing saved yet.</p> : data.entries.slice(0, 4).map((e) => <Item key={e.id} e={e} ret={ret} />)}
          </div>
        </section>

        <div className="stack">
          <section className="card waiting">
            <div className="card-head">
              <h2>Waiting on someone</h2>
              <span className="count">{data.openHandoffs.length}</span>
            </div>
            <div className="scroll">
              {data.openHandoffs.length === 0 ? (
                <p className="empty">Nothing waiting. Work passed between them shows up here.</p>
              ) : (
                data.openHandoffs.map((e) => (
                  <div className="wait" key={e.id}>
                    <div className="wait-who">
                      <Logo service={source(e.author).cls} size={30} />
                      <span>→</span>
                      <Logo service={e.assignee === "chatgpt" ? "gpt" : e.assignee === "claude" ? "claude" : "you"} size={30} />
                    </div>
                    <div className="wait-main">
                      <b>{e.title}</b>
                      <span className="muted">
                        {source(e.author).name} asked {assigneeName(e.assignee)} · {ago(e.created_at)}
                      </span>
                    </div>
                    <form action={completeAction}>
                      <Hidden name="id" value={e.id} />
                      <Hidden name="return" value={ret} />
                      <button className="btn small" type="submit">
                        Done
                      </button>
                    </form>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="card projects">
            <div className="card-head">
              <h2>Projects</h2>
              <span className="count">{data.statuses.length}</span>
            </div>
            <div className="scroll">
              {data.statuses.length === 0 ? <p className="empty">No project updates yet.</p> : null}
              {data.statuses.map((s) => (
                <a className="proj" key={s.id} href={link({ area: s.area })}>
                  <span className="proj-badge">{projectName(s.area).slice(0, 1)}</span>
                  <span className="proj-text">
                    <b>{projectName(s.area)}</b>
                    <span className="muted">{s.title}</span>
                  </span>
                  <span className="muted when">{ago(s.created_at)}</span>
                </a>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** One saved thing, written to be read: the full title, then what kind it is, who saved it and when. */
function Item({ e, ret }: { e: EntryRow; ret: string }) {
  const src = source(e.author);
  const k = KIND_LABEL[e.kind] ?? KIND_LABEL.note;
  return (
    <div className={`item${e.archived_at ? " dim" : ""}`}>
      <Logo service={src.cls} size={34} />
      <div className="item-main">
        <b>{e.title}</b>
        <span className="item-meta">
          <span className={`tag tag-${e.kind}`}>{e.kind === "handoff" && e.handoff_state === "done" ? "Done" : k.label}</span>
          <span>
            {src.name} · {projectName(e.area)} · {ago(e.created_at)}
          </span>
        </span>
        {e.completed_at ? (
          <span className="done">
            Done by {actorName(e.completed_by)} {ago(e.completed_at)}
            {e.completion_note ? `: ${e.completion_note}` : ""}
          </span>
        ) : null}
      </div>
      <details className="menu">
        <summary aria-label="More">•••</summary>
        <div className="menu-pop">
          {e.body ? <p className="menu-body">{e.body}</p> : null}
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

/** The full list, on its own page: search, filter by kind, read everything in full. */
function AllView({ data, filters, ret, link, more }: {
  data: Awaited<ReturnType<typeof loadDashboard>>;
  filters: { q?: string; kind?: string; archived: boolean; limit: number };
  ret: string;
  link: (c: Record<string, string | undefined>) => string;
  more: URLSearchParams;
}) {
  return (
    <div className="app all">
      <header className="bar">
        <a className="brand" href="/">
          <RelayLogo size={40} />
          <b>Relay</b>
          <span className="bar-sub">← Back to the dashboard</span>
        </a>
        <form className="search" method="get" action="/">
          <Hidden name="all" value="1" />
          <Icon d={ICONS.search} />
          <input name="q" placeholder="Search everything" defaultValue={filters.q} />
        </form>
      </header>
      <section className="card list">
        <div className="card-head">
          <h2>{filters.archived ? "Hidden items" : "Everything they remember"}</h2>
          <span className="muted">
            {data.total} {data.total === 1 ? "item" : "items"}
          </span>
        </div>
        <div className="chips">
          <a className={`chip${!filters.kind ? " on" : ""}`} href={link({ kind: undefined })}>
            All
          </a>
          {KINDS.map((k) => (
            <a key={k} className={`chip${filters.kind === k ? " on" : ""}`} href={link({ kind: k })}>
              {KIND_LABEL[k].plural}
            </a>
          ))}
          <a className={`chip${filters.archived ? " on" : ""}`} href={link({ archived: filters.archived ? undefined : "1" })}>
            Hidden ({data.counts.archived})
          </a>
        </div>
        <div className="scroll">
          {data.entries.length === 0 ? <p className="empty">Nothing matches that.</p> : data.entries.map((e) => <Item key={e.id} e={e} ret={ret} />)}
          {data.total > data.entries.length ? (
            <a className="more" href={`/?${more}`}>
              Load more ({data.total - data.entries.length} left)
            </a>
          ) : null}
        </div>
      </section>
    </div>
  );
}
