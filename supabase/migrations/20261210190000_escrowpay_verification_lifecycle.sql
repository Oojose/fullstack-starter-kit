-- EscrowPay participant verification and transaction lifecycle metadata.
-- Never store raw NIN, BVN, CAC documents, bank account numbers or webhook payloads here.
alter table public.payments
  add column if not exists provider_hold_expires_at timestamptz,
  add column if not exists provider_funding_instructions_expires_at timestamptz,
  add column if not exists provider_funded_amount numeric(20,2),
  add column if not exists provider_released_amount numeric(20,2),
  add column if not exists provider_refunded_amount numeric(20,2);

create table if not exists public.marketplace_provider_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  provider_name text not null check (provider_name = 'escrowpay'),
  subject_type text not null check (subject_type in ('individual','business')),
  verification_method text check (verification_method in ('nin','bvn','cac')),
  provider_subject_reference text,
  status text not null default 'not_started'
    check (status in ('not_started','pending','verified','rejected','expired','under_review')),
  verified_name_match boolean,
  verified_at timestamptz,
  expires_at timestamptz,
  last_checked_at timestamptz,
  safe_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, provider_name, subject_type)
);
create index if not exists marketplace_provider_verifications_status_idx
  on public.marketplace_provider_verifications(provider_name, status, updated_at desc);
alter table public.marketplace_provider_verifications enable row level security;
revoke all on public.marketplace_provider_verifications from anon, authenticated;
create unique index if not exists marketplace_provider_webhook_digest_fallback_uidx
  on public.marketplace_provider_webhook_events(provider_name, payload_digest)
  where provider_event_id is null;
comment on table public.marketplace_provider_verifications is
  'Server-only cache of EscrowPay verification outcome. Store no NIN/BVN/CAC document or raw identity number.';
