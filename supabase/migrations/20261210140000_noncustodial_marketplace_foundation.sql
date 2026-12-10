-- Non-custodial marketplace foundation. Additive only: existing records and legacy wallet tables are retained for controlled migration.
-- Do not apply to production until the corresponding application PR has been reviewed and a backup exists.

alter table public.seller_profiles
  add column if not exists marketplace_onboarding_status text not null default 'not_started'
    check (marketplace_onboarding_status in ('not_started','details_pending','provider_pending','active','rejected','suspended')),
  add column if not exists paystack_subaccount_code text,
  add column if not exists paystack_subaccount_verified_at timestamptz,
  add column if not exists marketplace_terms_version text,
  add column if not exists marketplace_terms_accepted_at timestamptz;

create unique index if not exists seller_profiles_paystack_subaccount_code_uidx
  on public.seller_profiles(paystack_subaccount_code)
  where paystack_subaccount_code is not null;

alter table public.orders
  add column if not exists buyer_purchase_terms_version text,
  add column if not exists buyer_purchase_terms_accepted_at timestamptz,
  add column if not exists seller_purchase_terms_version text,
  add column if not exists seller_purchase_terms_accepted_at timestamptz,
  add column if not exists transporter_mode text not null default 'none'
    check (transporter_mode in ('none','seller_selected')),
  add column if not exists transporter_payer text
    check (transporter_payer in ('buyer','seller','shared','not_applicable')),
  add column if not exists transporter_agreed_at timestamptz,
  add column if not exists transporter_agreed_by_buyer boolean not null default false,
  add column if not exists transporter_agreed_by_seller boolean not null default false,
  add column if not exists transporter_agreement_status text not null default 'not_required'
    check (transporter_agreement_status in ('not_required','pending_buyer','agreed','declined')),
  add column if not exists transporter_agreement_note text,
  add column if not exists buyer_acceptance_at timestamptz,
  add column if not exists buyer_rejection_at timestamptz,
  add column if not exists buyer_rejection_reason text,
  add column if not exists seller_return_confirmation_at timestamptz,
  add column if not exists marketplace_resolution_status text not null default 'not_applicable'
    check (marketplace_resolution_status in ('not_applicable','open','seller_confirmed','seller_contested','approved_for_provider_refund','provider_refund_pending','provider_refunded','provider_refund_failed','closed_no_refund'));

alter table public.payments
  add column if not exists payment_model text not null default 'legacy'
    check (payment_model in ('legacy','paystack_marketplace_split')),
  add column if not exists paystack_subaccount_code text,
  add column if not exists platform_commission_minor bigint,
  add column if not exists seller_share_minor bigint,
  add column if not exists paystack_reference text,
  add column if not exists checkout_url text,
  add column if not exists provider_verified_at timestamptz,
  add column if not exists provider_settlement_status text not null default 'unknown'
    check (provider_settlement_status in ('unknown','pending','settled','failed','reversed')),
  add column if not exists refund_status text not null default 'not_requested'
    check (refund_status in ('not_requested','requested','pending','processing','succeeded','failed','rejected'));

create unique index if not exists payments_paystack_reference_uidx
  on public.payments(paystack_reference)
  where paystack_reference is not null;

create table if not exists public.marketplace_refund_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  payment_id uuid not null references public.payments(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  reason text not null check (length(trim(reason)) between 5 and 2000),
  evidence jsonb not null default '[]'::jsonb,
  status text not null default 'requested'
    check (status in ('requested','seller_confirmed','seller_contested','admin_review','approved_for_provider_refund','provider_pending','refunded','provider_failed','rejected','withdrawn')),
  seller_response text,
  seller_responded_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete restrict,
  review_note text,
  provider_reference text,
  provider_refund_id text,
  provider_response jsonb,
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint marketplace_refund_evidence_array check (jsonb_typeof(evidence) = 'array')
);

create index if not exists marketplace_refund_requests_order_idx
  on public.marketplace_refund_requests(order_id, requested_at desc);
create index if not exists marketplace_refund_requests_status_idx
  on public.marketplace_refund_requests(status, requested_at);

alter table public.marketplace_refund_requests enable row level security;

drop policy if exists marketplace_refund_participants_read on public.marketplace_refund_requests;
create policy marketplace_refund_participants_read
  on public.marketplace_refund_requests
  for select to authenticated
  using (
    requested_by = (select auth.uid())
    or exists (
      select 1 from public.orders o
      where o.id = marketplace_refund_requests.order_id
        and (o.buyer_id = (select auth.uid()) or o.seller_id = (select auth.uid()))
    )
    or exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_platform_admin = true
    )
  );

-- All writes go through authenticated Edge Functions using server-side authorization and service-role access.
revoke insert, update, delete on public.marketplace_refund_requests from anon, authenticated;
grant select on public.marketplace_refund_requests to authenticated;

comment on column public.seller_profiles.paystack_subaccount_code is
  'Provider identifier for direct seller settlement. Never treat this as an independent Paystack merchant account.';
comment on column public.orders.transporter_mode is
  'Transport is optional. Seller-selected transporter requires both parties agreement; TES does not collect or hold transport charges.';
comment on column public.orders.marketplace_resolution_status is
  'TES dispute workflow state only; never represents custody, escrow, release, or movement of funds.';
comment on table public.marketplace_refund_requests is
  'Dispute/refund workflow record only. Actual money movement must be confirmed by Paystack and must never be simulated as a TES wallet credit.';
