-- 0036 — in-app voice/video call sessions (spec §24). The room lives at the provider; this table is the access list and the record.
-- Migration 0024 created an earlier, never-used shape of call_sessions (+ call_participants). Nothing wrote to it, so it is replaced here;
-- if (unexpectedly) it holds rows, stop rather than silently dropping them.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'call_sessions' and column_name = 'created_by') then
    if exists (select 1 from call_sessions) then raise exception 'call_sessions (old shape) contains rows; migrate them before applying 0036.'; end if;
    drop policy if exists call_sessions_party on call_sessions;
    drop table if exists call_participants;
    drop table call_sessions;
  end if;
end $$;
create table if not exists call_sessions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders(id), deal_id uuid references deals(id),
  started_by uuid not null references profiles(id),
  kind text not null check (kind in ('audio','video')),
  room_name text not null unique,
  status text not null default 'ringing' check (status in ('ringing','active','ended')),
  participants uuid[] not null,
  started_at timestamptz not null default now(), answered_at timestamptz, ended_at timestamptz,
  expires_at timestamptz not null,
  check ((order_id is not null)::int + (deal_id is not null)::int = 1)
);
create index if not exists call_sessions_order_idx on call_sessions(order_id, started_at desc);
alter table call_sessions enable row level security;
create policy call_sessions_participant_read on call_sessions for select using (auth.uid() = any(participants));
-- Writes only through the call-session function (service role).
