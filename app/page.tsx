import { formatWhen } from "@/lib/briefing";
import { loadDashboard } from "@/lib/dashboard";
import { ASSIGNEES, AUTHORS, type EntryRow, KINDS, savedBy, shortId } from "@/lib/entries";
import { requireSignedIn } from "@/lib/session";
import { addEntryAction, archiveAction, completeAction, reopenAction, restoreAction } from "./actions";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

const READER_LABEL: Record<string, string> = {
  "claude:app": "Jean Claude (Claude app)",
  "claude:code": "Jean Claude (Claude Code)",
  "chatgpt:jarvis": "Jarvis (ChatGPT)",
};

function readerLabel(reader: string) {
  if (READER_LABEL[reader]) return READER_LABEL[reader];
  const [a, s] = reader.split(":");
  return `${a === "claude" ? "Jean Claude" : a === "chatgpt" ? "Jarvis" : a} (${s})`;
}

function actorLabel(actor: string | null) {
  if (!actor) return "someone";
  if (actor.startsWith("roger:")) return "you";
  if (actor.startsWith("system:")) return "upkeep";
  return readerLabel(actor);
}

function Entry({ e, ret }: { e: EntryRow; ret: string }) {
  const edited = e.updated_at.getTime() - e.created_at.getTime() > 1000;
  return (
    <div className={`entry${e.archived_at ? " archived" : ""}`}>
      <div className="head">
        <span className={`pill kind kind-${e.kind}`}>{e.kind}</span>
        <a className="pill" href={`/?area=${encodeURIComponent(e.area)}`}>
          {e.area}
        </a>
        {e.kind === "handoff" ? (
          <span className={`pill${e.handoff_state === "done" ? " done" : ""}`}>
            {e.handoff_state === "done" ? "done" : `for ${e.assignee}`}
          </span>
        ) : null}
        {e.stale_since && e.handoff_state === "open" ? <span className="pill stale">stale</span> : null}
        <span className="title">{e.title}</span>
      </div>
      {e.body ? <p className="body">{e.body}</p> : null}
      {e.completed_at ? (
        <p className="body muted small">
          Done by {actorLabel(e.completed_by)} {formatWhen(e.completed_at)}
          {e.completion_note ? `: ${e.completion_note}` : ""}
        </p>
      ) : null}
      <div className="meta">
        <span className={`who who-${e.author}`}>{savedBy(e)}</span>
        <span>{formatWhen(e.created_at)}</span>
        {edited ? <span>updated {formatWhen(e.updated_at)}</span> : null}
        <span className="mono">{shortId(e.id)}</span>
        {e.tags.length ? <span>#{e.tags.join(" #")}</span> : null}
        {e.archived_at ? (
          <span>
            archived {formatWhen(e.archived_at)} by {actorLabel(e.archived_by)}
            {e.archive_reason ? `: ${e.archive_reason}` : ""}
          </span>
        ) : null}
      </div>
      <div className="actions">
        {e.kind === "handoff" && e.handoff_state === "open" && !e.archived_at ? (
          <form className="inline" action={completeAction}>
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="return" value={ret} />
            <input name="note" placeholder="Note (optional)" style={{ width: 180, padding: "4px 8px", fontSize: 12.5 }} />
            <button className="small" type="submit">
              Mark done
            </button>
          </form>
        ) : null}
        {e.kind === "handoff" && e.handoff_state === "done" && !e.archived_at ? (
          <form className="inline" action={reopenAction}>
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="return" value={ret} />
            <button className="small" type="submit">
              Reopen
            </button>
          </form>
        ) : null}
        {e.archived_at ? (
          <form className="inline" action={restoreAction}>
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="return" value={ret} />
            <button className="small" type="submit">
              Restore
            </button>
          </form>
        ) : (
          <form className="inline" action={archiveAction}>
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="return" value={ret} />
            <button className="small" type="submit">
              Archive
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<SP> }) {
  await requireSignedIn();
  const sp = await searchParams;
  const filters = {
    q: one(sp.q),
    kind: one(sp.kind),
    area: one(sp.area),
    author: one(sp.author),
    archived: one(sp.archived) === "1",
    limit: Math.min(500, Math.max(25, Number(one(sp.limit)) || 100)),
  };
  const data = await loadDashboard(filters);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries({ q: filters.q, kind: filters.kind, area: filters.area, author: filters.author })) if (v) qs.set(k, v);
  if (filters.archived) qs.set("archived", "1");
  const ret = "/" + (qs.toString() ? `?${qs}` : "");
  const more = new URLSearchParams(qs);
  more.set("limit", String(filters.limit + 100));

  const saved = one(sp.saved);
  const error = one(sp.error);
  const filtered = !!(filters.q || filters.kind || filters.area || filters.author || filters.archived);

  return (
    <main className="wrap">
      <header className="top">
        <h1>
          Claude GPT Relay <span>· shared memory</span>
        </h1>
        <form method="post" action="/api/auth/logout">
          <button className="small" type="submit">
            Sign out
          </button>
        </form>
      </header>

      <section className="stats">
        {["claude:app", "claude:code", "chatgpt:jarvis"].map((r) => {
          const rec = data.receipts.find((x) => x.reader === r);
          return (
            <div className="stat" key={r}>
              <div className="label">{readerLabel(r)} last check</div>
              <div className="value">{rec ? formatWhen(rec.last_checked_at) : "Not yet"}</div>
            </div>
          );
        })}
        {data.receipts
          .filter((r) => !READER_LABEL[r.reader])
          .map((r) => (
            <div className="stat" key={r.reader}>
              <div className="label">{readerLabel(r.reader)} last check</div>
              <div className="value">{formatWhen(r.last_checked_at)}</div>
            </div>
          ))}
        <div className="stat">
          <div className="label">Open handoffs</div>
          <div className="value">{data.openHandoffs.length}</div>
        </div>
        <div className="stat">
          <div className="label">Nightly upkeep</div>
          <div className="value">{data.upkeep ? formatWhen(data.upkeep.ran_at) : "Not run yet"}</div>
        </div>
      </section>

      <div className="grid">
        <div>
          {data.openHandoffs.length ? (
            <section className="panel">
              <h2>Open handoffs</h2>
              {data.openHandoffs.map((e) => (
                <Entry key={e.id} e={e} ret={ret} />
              ))}
            </section>
          ) : null}

          <section className="panel">
            <h2>{filters.archived ? "Archived" : filtered ? "Matching entries" : "Everything saved, newest first"}</h2>
            <form className="filters" method="get" action="/">
              <input className="q" name="q" placeholder="Search" defaultValue={filters.q} />
              <select name="kind" defaultValue={filters.kind ?? ""}>
                <option value="">All kinds</option>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <select name="area" defaultValue={filters.area ?? ""}>
                <option value="">All areas</option>
                {data.areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <select name="author" defaultValue={filters.author ?? ""}>
                <option value="">Anyone</option>
                {AUTHORS.map((a) => (
                  <option key={a} value={a}>
                    {a === "roger" ? "you" : a}
                  </option>
                ))}
              </select>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <label className="check">
                  <input type="checkbox" name="archived" value="1" defaultChecked={filters.archived} /> Archived
                </label>
                <button type="submit">Filter</button>
              </span>
            </form>
            {filtered ? (
              <p className="small muted" style={{ marginTop: -6 }}>
                {data.total} match{data.total === 1 ? "" : "es"} · <a href="/">Clear filters</a>
              </p>
            ) : null}
            {data.entries.length === 0 ? (
              <p className="empty">
                {filtered ? "Nothing matches." : "Nothing saved yet. Add a note on the right, or start a chat with either assistant."}
              </p>
            ) : (
              data.entries.map((e) => <Entry key={e.id} e={e} ret={ret} />)
            )}
            {data.total > data.entries.length ? (
              <p className="small">
                <a href={`/?${more}`}>Show more ({data.total - data.entries.length} left)</a>
              </p>
            ) : null}
          </section>
        </div>

        <aside>
          <section className="panel">
            <h2>Add a note for both</h2>
            {saved ? (
              <div className="notice ok">{saved === "duplicate" ? "That's already saved." : `Saved ${saved}. Both assistants will see it.`}</div>
            ) : null}
            {error ? <div className="notice err">{error}</div> : null}
            <form action={addEntryAction}>
              <input type="hidden" name="return" value={ret} />
              <div className="row2">
                <div className="field">
                  <label htmlFor="kind">Kind</label>
                  <select id="kind" name="kind" defaultValue="note">
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="assignee">For (handoffs)</label>
                  <select id="assignee" name="assignee" defaultValue="any">
                    {ASSIGNEES.filter((a) => a !== "roger").map((a) => (
                      <option key={a} value={a}>
                        {a === "any" ? "either" : a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="area">Area</label>
                <input id="area" name="area" list="areas" placeholder="makado, brand-deals, youtube…" />
                <datalist id="areas">
                  {data.areas.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor="title">Title</label>
                <input id="title" name="title" required maxLength={200} placeholder="One line that says the whole thing" />
              </div>
              <div className="field">
                <label htmlFor="body">Details</label>
                <textarea id="body" name="body" maxLength={20000} />
              </div>
              <button className="primary" type="submit">
                Save to Relay
              </button>
            </form>
          </section>

          <section className="panel">
            <h2>Project status</h2>
            {data.statuses.length === 0 ? <p className="empty">No status saved yet.</p> : null}
            {data.statuses.map((s) => (
              <div className="entry" key={s.id}>
                <div className="head">
                  <a className="pill" href={`/?area=${encodeURIComponent(s.area)}`}>
                    {s.area}
                  </a>
                  <span className="title">{s.title}</span>
                </div>
                {s.body ? <p className="body small">{s.body.length > 280 ? s.body.slice(0, 280) + " …" : s.body}</p> : null}
                <div className="meta">
                  <span className={`who who-${s.author}`}>{savedBy(s)}</span>
                  <span>{formatWhen(s.created_at)}</span>
                </div>
              </div>
            ))}
          </section>

          <section className="panel small muted">
            <h2>Relay</h2>
            {data.counts.active} active entries, {data.counts.archived} archived.{" "}
            {data.upkeep ? (
              <details style={{ marginTop: 8 }}>
                <summary>Last upkeep ({data.upkeep.trigger})</summary>
                <pre className="mono" style={{ whiteSpace: "pre-wrap" }}>
                  {JSON.stringify(data.upkeep.result, null, 2)}
                </pre>
              </details>
            ) : null}
          </section>
        </aside>
      </div>
    </main>
  );
}
