import "server-only";
import { db, withTimeout } from "./db";
import { AUTHORS, ENTRY_COLUMNS as COLUMNS, type EntryRow, KINDS, normalizeArea } from "./entries";

export interface Filters {
  q?: string;
  kind?: string;
  area?: string;
  author?: string;
  archived?: boolean;
  limit: number;
}

/**
 * Everything the dashboard shows. The queries run one after another on purpose: firing them all at once
 * through Supabase's transaction pooler left the queued ones hanging on the next page load.
 * Each is small, so the whole page still loads in a fraction of a second.
 */
export async function loadDashboard(f: Filters) {
  const sql = db();
  const where: string[] = [f.archived ? "archived_at is not null" : "archived_at is null"];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.kind && (KINDS as readonly string[]).includes(f.kind)) where.push(`kind = ${p(f.kind)}`);
  if (f.author && (AUTHORS as readonly string[]).includes(f.author)) where.push(`author = ${p(f.author)}`);
  if (f.area) where.push(`area = ${p(normalizeArea(f.area))}`);
  if (f.q) {
    const like = p(`%${f.q.replace(/[\\%_]/g, (m) => "\\" + m)}%`);
    where.push(`(search @@ websearch_to_tsquery('english', ${p(f.q)}) or title ilike ${like} or body ilike ${like})`);
  }
  const tz = process.env.RELAY_TIMEZONE || "America/Denver";
  const t = <T>(q: Promise<T>) => withTimeout(q, 10000);

  const entries = await t(
    sql.unsafe<Array<EntryRow & { total: string }>>(
      `select ${COLUMNS}, count(*) over () as total from relay.entries where ${where.join(" and ")}
        order by ${f.archived ? "archived_at" : "updated_at"} desc limit ${f.limit}`,
      params as never[],
    ),
  );
  const openHandoffs = await t(
    sql.unsafe<EntryRow[]>(
      `select ${COLUMNS} from relay.entries where kind = 'handoff' and handoff_state = 'open' and archived_at is null
        order by created_at asc limit 100`,
    ),
  );
  const statuses = await t(
    sql.unsafe<EntryRow[]>(
      `select * from (select distinct on (area) ${COLUMNS} from relay.entries where kind = 'status' and archived_at is null
        order by area, created_at desc) s order by created_at desc`,
    ),
  );
  const receipts = await t(sql<Array<{ reader: string; last_checked_at: Date; check_count: number }>>`
    select reader, last_checked_at, check_count from relay.receipts order by reader`);
  const upkeep = await t(sql<Array<{ ran_at: Date; trigger: string; result: Record<string, unknown> }>>`
    select ran_at, trigger, result from relay.upkeep_runs order by ran_at desc limit 1`);
  const areas = await t(sql<Array<{ area: string }>>`select distinct area from relay.entries where archived_at is null order by area`);
  const counts = await t(sql<Array<{ active: number; archived: number }>>`
    select count(*) filter (where archived_at is null)::int as active,
           count(*) filter (where archived_at is not null)::int as archived
      from relay.entries`);
  const saves = await t(sql<Array<{ reader: string; n: number; last: Date }>>`
    select author || ':' || surface as reader, count(*)::int as n, max(created_at) as last
      from relay.entries where author in ('claude', 'chatgpt') group by 1`);
  const activity = await t(sql<Array<{ day: string; author: string; n: number }>>`
    select to_char((created_at at time zone ${tz})::date, 'YYYY-MM-DD') as day, author, count(*)::int as n
      from relay.entries where created_at > now() - interval '14 days' group by 1, 2`);

  return {
    entries,
    total: Number(entries[0]?.total ?? 0),
    openHandoffs,
    statuses,
    receipts,
    upkeep: upkeep[0] ?? null,
    areas: areas.map((a) => a.area),
    counts: counts[0] ?? { active: 0, archived: 0 },
    saves,
    activity,
  };
}
