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
      connect_timeout: 10,
      onnotice: () => {},
    });
  }
  return globalThis.__relaySql;
}
