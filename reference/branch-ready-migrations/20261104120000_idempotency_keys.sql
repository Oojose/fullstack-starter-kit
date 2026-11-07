-- Idempotency keys: a retried request (double-click, flaky connection, back button) must not create a second order or take a second payment.
-- Edge Functions wrap their handler with idempotent() (supabase/functions/_shared/idempotency.ts); the browser sends one `Idempotency-Key` per user action.
-- Server-only table: no client can read or write it. Saved answers are pruned after 48 hours by the deliver-notifications worker.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

create table if not exists idempotency_keys (
  user_id uuid not null references profiles(id) on delete cascade,
  scope text not null,                          -- the endpoint, e.g. 'create-order'
  key text not null check (key ~ '^[A-Za-z0-9_-]{16,80}$'),
  request_hash text not null,                   -- SHA-256 of the request body: the same key with a different body is refused
  state text not null check (state in ('in_progress', 'done')),
  status int,
  response text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, scope, key)
);
GRANT ALL ON public.idempotency_keys TO service_role;

create index if not exists idempotency_keys_created_idx on idempotency_keys (created_at);
alter table idempotency_keys enable row level security;   -- no policies: only the service role (which bypasses RLS) can touch it
revoke all on idempotency_keys from anon, authenticated;

-- Checks (branch):
--   1. Call create-order twice with the same Idempotency-Key and body -> one order; the second response carries Idempotent-Replay: true and the same order.
--   2. Same key, different body -> 422. Same key while the first is running -> 409. A failed first call (402) then a retry with the same key -> runs again.
--   3. As a signed-in user: select * from idempotency_keys -> permission denied.
-- Rollback: drop table idempotency_keys;
