import postgres from "postgres";
import { requireEnv } from "./env";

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

/** Fail fast instead of hanging until the platform kills the request. */
export function withTimeout<T>(p: Promise<T>, ms = 12000): Promise<T> {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms))]);
}
