-- Cerebro: rate limits and health heartbeats. Additive; safe to run more than once.

-- Fixed-window counters. bucket is e.g. "login:<hashed ip>" or "writes:claude". Short-lived; not backed up.
create table if not exists relay.rate_limits (
  bucket        text primary key,
  window_start  timestamptz not null,
  hits          integer not null
);

-- The last time something that should happen regularly did happen (e.g. "backup"), for the health check.
create table if not exists relay.heartbeats (
  name    text primary key,
  at      timestamptz not null,
  detail  jsonb not null default '{}'::jsonb
);

alter table relay.rate_limits enable row level security;
alter table relay.heartbeats  enable row level security;
revoke all on relay.rate_limits from public;
revoke all on relay.heartbeats from public;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on relay.rate_limits from %I', r);
      execute format('revoke all on relay.heartbeats from %I', r);
    end if;
  end loop;
end $$;
