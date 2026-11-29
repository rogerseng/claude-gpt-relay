import { db } from "./db";
import { env, timezone } from "./env";

export const UPKEEP = {
  archiveDoneAfterDays: 30,
  statusHistoryKeep: 10,
  staleAfterDays: 14,
};

export function localParts(d = new Date(), tz = timezone()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

export function upkeepHour(): number {
  const h = Number(env("RELAY_UPKEEP_HOUR") ?? "2");
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 2;
}

export interface UpkeepResult {
  ran: boolean;
  skipped?: string;
  local_date: string;
  archived_done_handoffs: number;
  archived_duplicates: number;
  trimmed_status_history: number;
  flagged_stale_handoffs: number;
  cleared_stale_flags: number;
}

/**
 * Nightly housekeeping. Vercel cron runs in UTC, so vercel.json schedules this
 * at both 08:00 and 09:00 UTC and the run that lands on 2 AM local time does the
 * work. That keeps it at 2 AM Mountain through daylight saving changes.
 */
export async function runUpkeep(opts: { force?: boolean; trigger?: string } = {}): Promise<UpkeepResult> {
  const sql = db();
  const { date, hour } = localParts();
  const empty = {
    local_date: date,
    archived_done_handoffs: 0,
    archived_duplicates: 0,
    trimmed_status_history: 0,
    flagged_stale_handoffs: 0,
    cleared_stale_flags: 0,
  };

  if (!opts.force) {
    if (hour !== upkeepHour()) {
      return { ran: false, skipped: `It's ${hour}:00 in ${timezone()}; upkeep runs at ${upkeepHour()}:00.`, ...empty };
    }
    const [done] = await sql`select 1 as x from relay.upkeep_runs where local_date = ${date} and trigger = 'cron' limit 1`;
    if (done) return { ran: false, skipped: `Upkeep already ran for ${date}.`, ...empty };
  }

  const actor = "system:upkeep";
  const result = await sql.begin(async (tx) => {
    const archivedDone = await tx`
      update relay.entries set archived_at = now(), archived_by = ${actor},
        archive_reason = ${`Finished handoff, archived after ${UPKEEP.archiveDoneAfterDays} days`}
      where kind = 'handoff' and handoff_state = 'done' and archived_at is null
        and completed_at < now() - make_interval(days => ${UPKEEP.archiveDoneAfterDays})`;

    const dupes = await tx`
      with ranked as (
        select id, first_value(id) over w as keeper, row_number() over w as rn
          from relay.entries
         where archived_at is null
        window w as (partition by kind, area, title, body, assignee, handoff_state order by created_at)
      )
      update relay.entries e set archived_at = now(), archived_by = ${actor},
        archive_reason = 'Exact duplicate of ' || left(r.keeper::text, 8)
        from ranked r where e.id = r.id and r.rn > 1`;

    const trimmed = await tx`
      with ranked as (
        select id, row_number() over (partition by area order by created_at desc) as rn
          from relay.entries where kind = 'status' and archived_at is null
      )
      update relay.entries e set archived_at = now(), archived_by = ${actor},
        archive_reason = ${`Old status history (keeping the latest ${UPKEEP.statusHistoryKeep} per area)`}
        from ranked r where e.id = r.id and r.rn > ${UPKEEP.statusHistoryKeep}`;

    const flagged = await tx`
      update relay.entries set stale_since = now()
       where kind = 'handoff' and handoff_state = 'open' and archived_at is null and stale_since is null
         and updated_at < now() - make_interval(days => ${UPKEEP.staleAfterDays})`;

    const cleared = await tx`
      update relay.entries set stale_since = null
       where stale_since is not null and (handoff_state <> 'open' or archived_at is not null
         or updated_at >= now() - make_interval(days => ${UPKEEP.staleAfterDays}))`;

    return {
      archived_done_handoffs: archivedDone.count,
      archived_duplicates: dupes.count,
      trimmed_status_history: trimmed.count,
      flagged_stale_handoffs: flagged.count,
      cleared_stale_flags: cleared.count,
    };
  });

  const full: UpkeepResult = { ran: true, local_date: date, ...result };
  await sql`insert into relay.upkeep_runs (local_date, trigger, result)
            values (${date}, ${opts.trigger ?? "cron"}, ${sql.json(full as never)})`;
  return full;
}
