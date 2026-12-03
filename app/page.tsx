import { formatWhen } from "@/lib/briefing";
import { loadDashboard } from "@/lib/dashboard";
import { type EntryRow, KINDS } from "@/lib/entries";
import { CerebroLogo } from "@/lib/art";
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
  if (author === "chatgpt") return { name: "GPT", cls: "gpt" };
  if (author === "claude") return { name: "Claude", cls: "claude" };
  if (author === "roger") return { name: "You", cls: "you" };
  return { name: "Cerebro", cls: "sys" };
}
const actorName = (actor: string | null) => (actor ? source(actor.split(":")[0]).name : "someone");
const assigneeName = (a: string | null) => (a === "claude" ? "Claude" : a === "chatgpt" ? "GPT" : a === "roger" ? "you" : "either one");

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
  const special: Record<string, string> = { general: "General", youtube: "YouTube", "brand-deals": "Brand deals", warmread: "WarmRead", apps: "All apps", relay: "Cerebro", cerebro: "Cerebro" };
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
        <CerebroLogo size={size} />
      </span>
    );
  const src = service === "gpt" ? "/brands/chatgpt.webp" : "/brands/claude.png";
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="logo-dot" src={src} alt={service === "gpt" ? "GPT" : "Claude"} width={size} height={size} />;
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
    { reader: "chatgpt:jarvis", service: "gpt" as const, name: "GPT", fix: "Start a work chat in ChatGPT. Still red? Check the Cerebro (Relay) connector." },
    { reader: "claude:app", service: "claude" as const, name: "Claude", fix: "Start a chat in Claude. Still red? Re-add the Cerebro (Relay) connector." },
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
      <a className="skip" href="#feed">
        Skip to the Intelligence Feed
      </a>
      <header className="bar">
        <div className="brand">
          <CerebroLogo size={44} />
          <span className="brand-text">
            <b>Cerebro</b>
            <span className="bar-sub">Command Center · shared memory for GPT and Claude</span>
          </span>
        </div>
        <div className="bar-right">
          <a className="btn ghost" href="/?all=1">
            <Icon d={ICONS.search} />
            <span>Neural Search</span>
          </a>
          <span className={`status ${overall}`} role="status">
            <i aria-hidden />
            {liveCount === 3 ? "All minds connected" : `${liveCount} of 3 connected`}
          </span>
          <form method="post" action="/api/auth/logout">
            <button className="btn ghost" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="grid">
        <section className="card core" aria-labelledby="core-h">
          <div className="card-head">
            <h2 id="core-h">
              Neural Core <small>Who is connected right now</small>
            </h2>
            <span className="hint">Moving line: connected · Amber: quiet for 3 days · Red: not connected</span>
          </div>
          <NeuralCore sides={sides} />
          <h3 className="sub-h">Connected Minds</h3>
          <ul className="minds">
            {sides.map((s) => (
              <li className={`mind ${s.state}`} key={s.reader}>
                <Logo service={s.service} size={36} />
                <span className="mind-text">
                  <b>{s.name}</b>
                  <span className="mind-meta">{s.state === "off" ? s.fix : `Checked in ${ago(s.last)} · ${s.saves} saved`}</span>
                </span>
                <span className={`pill ${s.state}`}>
                  <i aria-hidden />
                  {STATE_WORD[s.state]}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card compose" aria-labelledby="compose-h">
          <form action={quickNoteAction}>
            <Hidden name="return" value={ret} />
            <div className="card-head">
              <h2 id="compose-h">
                Tell both of them <small>Saved to Cerebro for GPT and Claude</small>
              </h2>
            </div>
            <fieldset className="seg">
              <legend className="sr">What is it</legend>
              <label>
                <input type="radio" name="mode" value="note" defaultChecked />
                <span>Remember</span>
              </label>
              <label>
                <input type="radio" name="mode" value="todo" />
                <span>To do</span>
              </label>
            </fieldset>
            {saved ? (
              <div className="notice ok" role="status">
                {saved === "duplicate" ? "They already know that." : "Saved. Both will see it next chat."}
              </div>
            ) : null}
            {error ? (
              <div className="notice err" role="alert">
                {error}
              </div>
            ) : null}
            <label className="sr" htmlFor="compose-text">
              Message
            </label>
            <textarea id="compose-text" name="text" required maxLength={20000} placeholder="I'm off the week of Dec 22, don't schedule anything." />
            <fieldset className="who">
              <legend>For</legend>
              <label>
                <input type="radio" name="for" value="chatgpt" />
                <b>GPT</b>
              </label>
              <label>
                <input type="radio" name="for" value="claude" />
                <b>Claude</b>
              </label>
              <label>
                <input type="radio" name="for" value="any" defaultChecked />
                <b>Either</b>
              </label>
            </fieldset>
            <div className="compose-row">
              <label className="sr" htmlFor="compose-area">
                Project
              </label>
              <input id="compose-area" name="area" list="areas" placeholder="Project (optional)" />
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

        <section className="card feed" id="feed" aria-labelledby="feed-h">
          <div className="card-head">
            <h2 id="feed-h">
              Intelligence Feed <small>Latest saved</small>
            </h2>
            <a className="see-all" href="/?all=1">
              See everything ({data.counts.active})
            </a>
          </div>
          <div className="scroll">
            {data.entries.length === 0 ? <p className="empty">Nothing saved yet.</p> : data.entries.slice(0, 5).map((e) => <Item key={e.id} e={e} ret={ret} />)}
          </div>
        </section>

        <div className="stack">
          <section className="card waiting" aria-labelledby="tx-h">
            <div className="card-head">
              <h2 id="tx-h">
                Transmissions <small>Waiting on someone</small>
              </h2>
              <span className="count" aria-label={`${data.openHandoffs.length} waiting`}>
                {data.openHandoffs.length}
              </span>
            </div>
            <div className="scroll">
              {data.openHandoffs.length === 0 ? (
                <p className="empty">Nothing waiting. Work passed between them shows up here.</p>
              ) : (
                data.openHandoffs.map((e) => (
                  <div className="wait" key={e.id}>
                    <div className="wait-who" aria-hidden>
                      <Logo service={source(e.author).cls} size={28} />
                      <span className="arrow">→</span>
                      <Logo service={e.assignee === "chatgpt" ? "gpt" : e.assignee === "claude" ? "claude" : "you"} size={28} />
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
                      <button className="btn small" type="submit" aria-label={`Mark done: ${e.title}`}>
                        Done
                      </button>
                    </form>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="card projects" aria-labelledby="ib-h">
            <div className="card-head">
              <h2 id="ib-h">
                Intelligence Briefing <small>Where each project stands</small>
              </h2>
              <span className="count">{data.statuses.length}</span>
            </div>
            <div className="scroll">
              {data.statuses.length === 0 ? <p className="empty">No project updates yet.</p> : null}
              {data.statuses.map((s) => (
                <a className="proj" key={s.id} href={link({ area: s.area, all: "1" })}>
                  <span className="proj-badge" aria-hidden>
                    {projectName(s.area).slice(0, 1)}
                  </span>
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
      </main>
    </div>
  );
}

type Side = { reader: string; service: "gpt" | "claude"; name: string; state: "live" | "quiet" | "off" };

/** The concentric rings: GPT wired in on the left, Claude and Claude Code on the right. Decorative; the list below says the same in words. */
function NeuralCore({ sides }: { sides: Side[] }) {
  const pos = [
    { x: 78, y: 120 },
    { x: 622, y: 70 },
    { x: 622, y: 170 },
  ];
  const cx = 350;
  const cy = 120;
  const wire = (i: number) => {
    const { x, y } = pos[i];
    const edge = x < cx ? cx - 92 : cx + 92;
    const mid = x < cx ? (x + edge) / 2 : (x + edge) / 2;
    return `M${edge} ${cy} H${mid} V${y} H${x < cx ? x + 30 : x - 30}`;
  };
  return (
    <div className="core-art" aria-hidden>
      <svg viewBox="0 0 700 240" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="ring-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#62DFFF" />
            <stop offset="1" stopColor="#8B5CF6" />
          </linearGradient>
          <radialGradient id="core-glow">
            <stop offset="0" stopColor="#62DFFF" stopOpacity=".35" />
            <stop offset="1" stopColor="#62DFFF" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={cx} cy={cy} r="110" fill="url(#core-glow)" />
        {[...sides.map((s, i) => ({ s, i }))]
          .sort((a, b) => (a.s.state === "off" ? 0 : 1) - (b.s.state === "off" ? 0 : 1))
          .map(({ s, i }) => (
            <g key={s.reader} className={`w ${s.state}`}>
              <path className="w-base" d={wire(i)} />
              <path className="w-flow" d={wire(i)} />
            </g>
          ))}
        <g className="rings" fill="none" stroke="url(#ring-g)" strokeLinecap="round">
          <circle className="ring r3" cx={cx} cy={cy} r="92" strokeWidth="2" strokeDasharray="120 18 40 18" />
          <circle className="ring r2" cx={cx} cy={cy} r="66" strokeWidth="2.5" strokeDasharray="90 14" />
          <circle className="ring r1" cx={cx} cy={cy} r="40" strokeWidth="3" strokeDasharray="60 10" />
        </g>
        <circle cx={cx} cy={cy} r="20" fill="#0B1427" stroke="#62DFFF" strokeWidth="2" />
        <circle cx={cx} cy={cy} r="6" fill="#E5F5FF" />
        {sides.map((s, i) => (
          <g key={s.reader} className={`node ${s.state}`}>
            <circle cx={pos[i].x} cy={pos[i].y} r="30" className="node-ring" />
            <image
              href={s.service === "gpt" ? "/brands/chatgpt.webp" : "/brands/claude.png"}
              x={pos[i].x - 22}
              y={pos[i].y - 22}
              width="44"
              height="44"
              clipPath="circle(22px)"
            />
            <text x={pos[i].x} y={pos[i].y + 48} textAnchor="middle" className="node-label">
              {s.name}
            </text>
            {s.state === "off" ? (
              <g className="break" transform={`translate(${pos[i].x < cx ? pos[i].x + 52 : pos[i].x - 52} ${pos[i].y})`}>
                <circle r="11" />
                <path d="M-4 -4 L4 4 M4 -4 L-4 4" />
              </g>
            ) : null}
          </g>
        ))}
      </svg>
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
        <summary aria-label={`More about: ${e.title}`}>•••</summary>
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
  filters: { q?: string; kind?: string; area?: string; archived: boolean; limit: number };
  ret: string;
  link: (c: Record<string, string | undefined>) => string;
  more: URLSearchParams;
}) {
  return (
    <div className="app all">
      <header className="bar">
        <a className="brand" href="/">
          <CerebroLogo size={44} />
          <span className="brand-text">
            <b>Cerebro</b>
            <span className="bar-sub">← Back to the Command Center</span>
          </span>
        </a>
        <form className="search" method="get" action="/" role="search">
          <Hidden name="all" value="1" />
          <Icon d={ICONS.search} />
          <label className="sr" htmlFor="q">
            Neural Search
          </label>
          <input id="q" name="q" type="search" placeholder="Search everything they remember" defaultValue={filters.q} />
        </form>
      </header>
      <main className="card list" aria-labelledby="list-h">
        <div className="card-head">
          <h2 id="list-h">
            Neural Search <small>{filters.archived ? "Hidden items" : "Everything they remember"}</small>
          </h2>
          <span className="muted">
            {data.total} {data.total === 1 ? "item" : "items"}
          </span>
        </div>
        <nav className="chips" aria-label="Filter by kind">
          <a className={`chip${!filters.kind ? " on" : ""}`} href={link({ kind: undefined })} aria-current={!filters.kind ? "page" : undefined}>
            All
          </a>
          {KINDS.map((k) => (
            <a key={k} className={`chip${filters.kind === k ? " on" : ""}`} href={link({ kind: k })} aria-current={filters.kind === k ? "page" : undefined}>
              {KIND_LABEL[k].plural}
            </a>
          ))}
          <a className={`chip${filters.archived ? " on" : ""}`} href={link({ archived: filters.archived ? undefined : "1" })}>
            Hidden ({data.counts.archived})
          </a>
          {filters.area ? (
            <a className="chip clear" href={link({ area: undefined })}>
              Project: {projectName(filters.area)} ✕
            </a>
          ) : null}
        </nav>
        <div className="scroll">
          {data.entries.length === 0 ? <p className="empty">Nothing matches that.</p> : data.entries.map((e) => <Item key={e.id} e={e} ret={ret} />)}
          {data.total > data.entries.length ? (
            <a className="more" href={`/?${more}`}>
              Load more ({data.total - data.entries.length} left)
            </a>
          ) : null}
        </div>
      </main>
    </div>
  );
}
