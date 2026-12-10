-- EscrowPay provider foundation for TES.
-- Additive only: Paystack columns and historical records remain untouched for audit/rollback.
-- Do not apply to production until the API Services Agreement and sandbox contract are verified.

alter table public.payments
  add column if not exists provider_name text not null default 'legacy',
  add column if not exists provider_transaction_id text,
  add column if not exists provider_checkout_reference text,
  add column if not exists provider_funded_at timestamptz,
  add column if not exists provider_released_at timestamptz,
  add column if not exists provider_refunded_at timestamptz,
  add column if not exists provider_last_status text,
  add column if not exists provider_metadata jsonb not null default '{}'::jsonb;

create unique index if not exists payments_provider_transaction_uidx
  on public.payments(provider_name, provider_transaction_id)
  where provider_transaction_id is not null;

create table if not exists public.marketplace_provider_operations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  payment_id uuid not null references public.payments(id) on delete restrict,
  provider_name text not null check (provider_name in ('escrowpay')),
  operation text not null check (operation in ('create','release','partial_release','refund','status_check')),
  idempotency_key text not null unique,
  request_fingerprint text not null,
  provider_operation_id text,
  status text not null default 'queued'
    check (status in ('queued','processing','succeeded','failed','unknown','under_review')),
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  response_code integer,
  response_summary jsonb not null default '{}'::jsonb,
  requested_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists marketplace_provider_operations_order_idx
  on public.marketplace_provider_operations(order_id, created_at desc);
create index if not exists marketplace_provider_operations_status_idx
  on public.marketplace_provider_operations(status, created_at);

create table if not exists public.marketplace_provider_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider_name text not null check (provider_name in ('escrowpay')),
  provider_event_id text,
  event_type text not null,
  provider_transaction_id text,
  payload_digest text not null,
  processing_status text not null default 'received'
    check (processing_status in ('received','processed','ignored','failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_code text,
  unique(provider_name, provider_event_id)
);

create index if not exists marketplace_provider_webhook_tx_idx
  on public.marketplace_provider_webhook_events(provider_name, provider_transaction_id);

alter table public.marketplace_provider_operations enable row level security;
alter table public.marketplace_provider_webhook_events enable row level security;
revoke all on public.marketplace_provider_operations from anon, authenticated;
revoke all on public.marketplace_provider_webhook_events from anon, authenticated;

comment on table public.marketplace_provider_operations is
  'Server-managed idempotent EscrowPay create/release/refund operation journal. It is not a customer wallet or funds ledger.';
comment on table public.marketplace_provider_webhook_events is
  'EscrowPay webhook inbox for signature-verified, deduplicated provider events. Never treat unverified payloads as proof of funds.';
