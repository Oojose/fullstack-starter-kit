-- 0026: wallet top-ups (money in). Intents are created by the server only; the ledger is credited only from a VERIFIED provider event.
create table if not exists topup_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  reference text not null unique,                              -- our reference, sent to the provider
  provider text not null default 'paystack',
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending','credited','failed','abandoned')),
  created_at timestamptz not null default now(),
  credited_at timestamptz
);
create index if not exists topup_intents_user_idx on topup_intents(user_id, created_at desc);

-- Provider events we've already handled: the unique key is what makes webhook retries harmless.
create table if not exists payment_webhook_events (
  provider text not null, event_id text not null,
  reference text, outcome text not null, received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

alter table topup_intents enable row level security;
alter table payment_webhook_events enable row level security;
create policy topup_intents_select_own on topup_intents for select using (user_id = auth.uid());
-- No insert/update policies and none at all on payment_webhook_events: only Edge Functions (service role) write these.
