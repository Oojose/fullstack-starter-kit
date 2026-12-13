-- EscrowPay sandbox participant and payout-account mappings.
-- Additive only: legacy Paystack/wallet/ledger rows remain available for historical audit.
-- No live credential or funds movement is enabled by this migration.

create table if not exists public.marketplace_provider_participants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  provider_name text not null check (provider_name = 'escrowpay'),
  provider_environment text not null default 'test' check (provider_environment = 'test'),
  party_id text not null,
  subject_type text not null check (subject_type in ('individual','business')),
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','rejected','under_review','expired')),
  verified_name_match boolean,
  verified_at timestamptz,
  expires_at timestamptz,
  last_checked_at timestamptz,
  safe_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider_name, provider_environment, user_id),
  unique(provider_name, provider_environment, party_id)
);

create index if not exists marketplace_provider_participants_status_idx
  on public.marketplace_provider_participants(provider_name, verification_status, updated_at desc);

create table if not exists public.marketplace_provider_payout_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  provider_name text not null check (provider_name = 'escrowpay'),
  provider_environment text not null default 'test' check (provider_environment = 'test'),
  provider_party_id text not null,
  payout_account_id text not null,
  bank_code text not null,
  bank_name text,
  account_last4 text not null check (account_last4 ~ '^[0-9]{4}$'),
  account_name_match boolean,
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','rejected','disabled','under_review')),
  payout_eligible boolean not null default false,
  is_default boolean not null default false,
  safe_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider_name, provider_environment, payout_account_id)
);

create index if not exists marketplace_provider_payout_accounts_user_idx
  on public.marketplace_provider_payout_accounts(user_id, verification_status, is_default desc);

alter table public.payments
  add column if not exists provider_environment text,
  add column if not exists provider_checkout_url text,
  add column if not exists provider_checkout_expires_at timestamptz;

alter table public.payments
  drop constraint if exists payments_payment_model_check;

alter table public.payments
  add constraint payments_payment_model_check
  check (payment_model = any (array['legacy'::text, 'paystack_marketplace_split'::text, 'escrowpay_marketplace'::text]));

alter table public.marketplace_provider_participants enable row level security;
alter table public.marketplace_provider_payout_accounts enable row level security;
revoke all on public.marketplace_provider_participants from anon, authenticated;
revoke all on public.marketplace_provider_payout_accounts from anon, authenticated;

comment on table public.marketplace_provider_participants is
  'Server-only mapping from TES auth users to verified EscrowPay test parties. Never stores raw NIN, BVN, CAC identifiers or documents.';
comment on table public.marketplace_provider_payout_accounts is
  'Server-only verified EscrowPay test payout destinations. Stores only last four account digits and provider eligibility metadata; never raw account numbers.';
