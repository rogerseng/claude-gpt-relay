import postgres from "postgres";
import { requireEnv } from "./env";
import { RelayError } from "./errors";

declare global {
  // eslint-disable-next-line no-var
  var __relaySql: postgres.Sql | undefined;
}

/** One small pool per server instance. prepare:false keeps it compatible with Supabase's transaction pooler. */
export function db(): postgres.Sql {
  if (!globalThis.__relaySql) {
    globalThis.__relaySql = postgres(requireEnv("DATABASE_URL"), {
      prepare: false,
      max: 5,
      idle_timeout: 20,
      max_lifetime: 60 * 5, // recycle connections so a stale one can't hang a request
      connect_timeout: 10,
      onnotice: () => {},
    });
  }
  return globalThis.__relaySql;
}

export class DbTimeout extends Error {
  constructor(ms: number) {
    super(`timed out after ${ms} ms`);
  }
}

/** Fail fast instead of hanging until the platform kills the request. */
export function withTimeout<T>(p: PromiseLike<T>, ms = 12000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(p),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DbTimeout(ms)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** A dropped connection or a timeout: worth one more try. A bad query or a constraint error is not. */
function isTransient(err: unknown): boolean {
  if (err instanceof DbTimeout) return true;
  const e = err as { code?: string; errno?: string } | null;
  const code = String(e?.code ?? e?.errno ?? "");
  return /^(08|57P0)/.test(code) || ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "CONNECT_TIMEOUT"].includes(code);
}

const BUSY = "Cerebro's database didn't answer in time. Nothing was changed. Try again in a moment.";
const MAYBE_SAVED =
  "Cerebro's database didn't confirm in time, so this may or may not have gone through. Search for it (or get it by ID) before trying again.";

/**
 * A read: time-limited, and retried once after a dropped connection or timeout. Pass a function that builds the
 * query, because a postgres.js query runs once and can't be re-awaited.
 */
export async function readQuery<T>(make: () => PromiseLike<T>, ms = 10000): Promise<T> {
  try {
    return await withTimeout(make(), ms);
  } catch (err) {
    if (!isTransient(err)) throw err;
    try {
      return await withTimeout(make(), ms);
    } catch (again) {
      if (isTransient(again)) throw new RelayError(503, "db_busy", BUSY);
      throw again;
    }
  }
}

/** A write: time-limited, never retried here (a retry could save twice). A timeout says it may have gone through. */
export async function writeQuery<T>(p: PromiseLike<T>, ms = 12000): Promise<T> {
  try {
    return await withTimeout(p, ms);
  } catch (err) {
    if (isTransient(err)) throw new RelayError(503, "db_unconfirmed", MAYBE_SAVED);
    throw err;
  }
}

/**
 * Run queries one after another. Firing several at once through Supabase's transaction pooler can leave
 * the queued ones hanging, so anything that needs more than one query uses this instead of Promise.all.
 * postgres.js queries only start when awaited, so passing them in an array still runs them in order.
 */
export async function inOrder<T extends readonly unknown[]>(queries: readonly [...T]): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const out: unknown[] = [];
  for (const q of queries) {
    try {
      out.push(await withTimeout(Promise.resolve(q), 10000));
    } catch (err) {
      if (err instanceof DbTimeout) throw new RelayError(503, "db_busy", BUSY);
      throw err;
    }
  }
  return out as { -readonly [K in keyof T]: Awaited<T[K]> };
}
