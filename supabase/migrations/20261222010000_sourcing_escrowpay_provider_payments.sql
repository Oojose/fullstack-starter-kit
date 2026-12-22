-- EscrowPay-backed sourcing payees while preserving the internal escrow ledger and reservation record.
-- Provider payments are authoritative for real funds; the internal ledger remains the auditable settlement mirror.

alter table public.sourcing_requests
  add column if not exists provider_funded_minor bigint not null default 0,
  add column if not exists provider_funded_at timestamptz,
  add column if not exists provider_refunded_at timestamptz;

-- Introduce an explicit funding-pending state while keeping every existing state valid.
alter table public.sourcing_requests drop constraint if exists sourcing_requests_status_check;
alter table public.sourcing_requests
  add constraint sourcing_requests_status_check check (status = any (array[
    'DRAFT','SUBMITTED','MATCHING','SOURCER_OFFERED','SOURCER_ACCEPTED','VERIFYING','NEGOTIATING',
    'QUOTE_READY','CLIENT_APPROVAL_REQUIRED','PAYMENT_PENDING','FUNDED','PROCUREMENT_IN_PROGRESS',
    'PURCHASED','DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED',
    'INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','REJECTED','CANCELLED','EXPIRED',
    'DISPUTED','PROCUREMENT_FAILED','DELIVERY_FAILED','REFUNDED','RESOLVED'
  ])) not valid;
alter table public.sourcing_requests validate constraint sourcing_requests_status_check;

alter table public.wallet_reservations
  add column if not exists reservation_source text not null default 'wallet',
  add column if not exists provider_reference text,
  add column if not exists provider_payment_count integer not null default 0,
  add column if not exists funded_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.wallet_reservations'::regclass
      and conname = 'wallet_reservations_reservation_source_check'
  ) then
    alter table public.wallet_reservations
      add constraint wallet_reservations_reservation_source_check
      check (reservation_source in ('wallet', 'escrowpay')) not valid;
  end if;
end
$$;

alter table public.wallet_reservations
  validate constraint wallet_reservations_reservation_source_check;

create unique index if not exists wallet_reservations_one_per_sourcing_request_uidx
  on public.wallet_reservations (sourcing_request_id);

create table if not exists public.sourcing_provider_payments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.sourcing_requests(id) on delete restrict,
  quote_id uuid not null references public.sourcing_quotes(id) on delete restrict,
  payer_id uuid not null references auth.users(id) on delete restrict,
  payee_id uuid references auth.users(id) on delete restrict,
  payee_role text not null check (payee_role in ('sourcer', 'delivery_agent', 'platform')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  provider_name text not null default 'escrowpay' check (provider_name = 'escrowpay'),
  provider_environment text not null default 'test' check (provider_environment in ('test', 'live')),
  provider_party_id text not null,
  provider_payout_account_id text not null,
  provider_transaction_id text unique,
  provider_checkout_session_id text,
  provider_checkout_url text,
  provider_last_status text,
  provider_funded_minor bigint not null default 0 check (provider_funded_minor >= 0),
  provider_released_minor bigint not null default 0 check (provider_released_minor >= 0),
  provider_refunded_minor bigint not null default 0 check (provider_refunded_minor >= 0),
  provider_settlement_status text not null default 'pending',
  refund_status text not null default 'not_requested',
  status text not null default 'pending',
  provider_metadata jsonb not null default '{}'::jsonb,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sourcing_provider_payments_payee_identity_check
    check ((payee_role = 'platform' and payee_id is null) or (payee_role <> 'platform' and payee_id is not null))
);

create unique index if not exists sourcing_provider_payments_one_role_per_quote_uidx
  on public.sourcing_provider_payments (request_id, quote_id, payee_role);

create index if not exists sourcing_provider_payments_request_status_idx
  on public.sourcing_provider_payments (request_id, status, created_at desc);

create index if not exists sourcing_provider_payments_stale_idx
  on public.sourcing_provider_payments (updated_at)
  where provider_transaction_id is not null and status in ('pending', 'processing');

alter table public.sourcing_provider_payments enable row level security;

revoke all on table public.sourcing_provider_payments from public, anon, authenticated;
grant all on table public.sourcing_provider_payments to service_role;

drop policy if exists sourcing_provider_payments_party_select on public.sourcing_provider_payments;

create or replace function public.get_sourcing_provider_payment_status(p_request_id uuid)
returns table (
  id uuid,
  payee_role text,
  amount_minor bigint,
  currency text,
  status text,
  provider_last_status text,
  provider_funded_minor bigint,
  provider_released_minor bigint,
  provider_refunded_minor bigint,
  checkout_url text
)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null or (
    not public.is_sourcing_party(p_request_id)
    and not exists (select 1 from public.sourcing_requests r where r.id = p_request_id and r.transporter_id = auth.uid())
  ) then
    raise exception 'Not authorized to view sourcing payment status.'
      using errcode = '42501';
  end if;

  return query
  select p.id, p.payee_role, p.amount_minor, p.currency, p.status, p.provider_last_status,
         p.provider_funded_minor, p.provider_released_minor, p.provider_refunded_minor,
         case when r.client_id = auth.uid() then p.provider_checkout_url else null end
  from public.sourcing_provider_payments p
  join public.sourcing_requests r on r.id = p.request_id
  where p.request_id = p_request_id
    and (
      public.is_sourcing_party(p_request_id)
      or (r.transporter_id = auth.uid() and p.payee_id = auth.uid() and p.payee_role = 'delivery_agent')
    )
  order by p.created_at;
end
$function$;

revoke all on function public.get_sourcing_provider_payment_status(uuid) from public, anon;
grant execute on function public.get_sourcing_provider_payment_status(uuid) to authenticated, service_role;

comment on table public.sourcing_provider_payments is
  'Per-payee EscrowPay test transactions for sourcing. Provider records are authoritative; wallet_reservations and financial_ledger remain internal accounting mirrors.';
comment on column public.wallet_reservations.reservation_source is
  'wallet for legacy internal reservations; escrowpay for provider-funded sourcing reservations mirrored in the internal ledger.';

-- Lock the delivery payee once provider checkout starts so the funded allocation cannot drift.
create or replace function public.set_sourcing_transporter(p_request uuid, p_agent uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_r public.sourcing_requests%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated.' using errcode = '42501'; end if;
  select * into v_r from public.sourcing_requests where id = p_request for update;
  if not found or (v_uid <> v_r.client_id and v_uid is distinct from v_r.sourcer_id) then
    raise exception 'Request not found.' using errcode = '42501';
  end if;
  if v_r.status not in ('SOURCER_OFFERED', 'SOURCER_ACCEPTED', 'VERIFYING', 'NEGOTIATING', 'QUOTE_READY', 'CLIENT_APPROVAL_REQUIRED') then
    raise exception 'Transporter assignment is locked once payment checkout begins.';
  end if;
  if p_agent is not null and not exists (
    select 1 from public.known_transporters where owner_id = v_uid and agent_id = p_agent
  ) then
    raise exception 'Add this transporter to your list first.';
  end if;
  update public.sourcing_requests set transporter_id = p_agent where id = p_request;
  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, after_state)
  values (v_uid, 'SOURCING_TRANSPORTER_SET', 'sourcing_request', p_request, jsonb_build_object('transporter', p_agent));
end
$function$;

revoke all on function public.set_sourcing_transporter(uuid, uuid) from public, anon;
grant execute on function public.set_sourcing_transporter(uuid, uuid) to authenticated, service_role;

revoke all on function public.sourcing_transporter(uuid) from public, anon;
grant execute on function public.sourcing_transporter(uuid) to authenticated, service_role;
