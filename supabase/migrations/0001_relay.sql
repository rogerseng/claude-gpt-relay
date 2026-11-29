-- Claude GPT Relay: database schema
-- Paste this whole file into the Supabase SQL Editor and click Run.
-- It is safe to run more than once.

create schema if not exists relay;

-- Everything either assistant (or you) saves.
create table if not exists relay.entries (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('decision', 'fact', 'preference', 'status', 'handoff', 'note')),
  area             text not null default 'general' check (area ~ '^[a-z0-9][a-z0-9-]{0,47}$'),
  title            text not null check (char_length(title) between 1 and 200),
  body             text not null default '' check (char_length(body) <= 20000),
  tags             text[] not null default '{}',

  -- Handoffs only
  assignee         text check (assignee in ('claude', 'chatgpt', 'roger', 'any')),
  handoff_state    text check (handoff_state in ('open', 'done')),
  completed_at     timestamptz,
  completed_by     text,
  completion_note  text,
  stale_since      timestamptz,

  -- Who saved it, and who touched it last (e.g. "claude:code", "chatgpt:morgan", "roger:dashboard")
  author           text not null check (author in ('claude', 'chatgpt', 'roger', 'system')),
  surface          text not null default 'default',
  last_actor       text not null,

  supersedes       uuid references relay.entries (id) on delete set null,
  seed_key         text unique,

  archived_at      timestamptz,
  archived_by      text,
  archive_reason   text,

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  search tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', replace(area, '-', ' ')), 'A') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  ) stored,

  constraint handoff_fields check (
    (kind = 'handoff' and assignee is not null and handoff_state is not null)
    or (kind <> 'handoff' and assignee is null and handoff_state is null)
  )
);

create index if not exists entries_search_idx   on relay.entries using gin (search);
create index if not exists entries_updated_idx  on relay.entries (updated_at desc);
create index if not exists entries_created_idx  on relay.entries (created_at desc);
create index if not exists entries_area_idx     on relay.entries (area, kind, created_at desc);
create index if not exists entries_open_handoffs_idx on relay.entries (assignee, created_at)
  where kind = 'handoff' and handoff_state = 'open' and archived_at is null;

-- One read receipt per assistant surface ("claude:app", "claude:code", "chatgpt:morgan").
create table if not exists relay.receipts (
  reader               text primary key,
  assistant            text not null,
  surface              text not null,
  last_checked_at      timestamptz not null,
  previous_checked_at  timestamptz,
  check_count          integer not null default 1
);

-- A log of nightly upkeep runs.
create table if not exists relay.upkeep_runs (
  id          bigserial primary key,
  local_date  date not null,
  ran_at      timestamptz not null default now(),
  trigger     text not null default 'cron',
  result      jsonb not null default '{}'::jsonb
);
create index if not exists upkeep_runs_date_idx on relay.upkeep_runs (local_date desc);

-- Lock it down. Relay connects as the database owner, which bypasses row level
-- security. Supabase's public API roles (anon, authenticated) get nothing.
alter table relay.entries     enable row level security;
alter table relay.receipts    enable row level security;
alter table relay.upkeep_runs enable row level security;

revoke all on schema relay from public;
revoke all on all tables in schema relay from public;
revoke all on all sequences in schema relay from public;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema relay from %I', r);
      execute format('revoke all on all tables in schema relay from %I', r);
      execute format('revoke all on all sequences in schema relay from %I', r);
      execute format('alter default privileges in schema relay revoke all on tables from %I', r);
    end if;
  end loop;
end $$;
