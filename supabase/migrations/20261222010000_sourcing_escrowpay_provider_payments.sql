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


-- Transporters receive only a delivery-scoped projection through RPCs; never grant raw request-row SELECT.
create or replace function public.list_transporter_sourcing_requests()
returns setof jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'Not authenticated.' using errcode = '42501'; end if;
  return query
  select jsonb_build_object(
    'id', r.id,
    'client_id', '',
    'client_role', 'buyer',
    'client_name', '',
    'sourcer_id', null,
    'sourcer_name', null,
    'status', r.status,
    'category', r.category,
    'product_type', r.product_type,
    'quantity', r.quantity,
    'unit', r.unit,
    'attributes', '{}'::jsonb,
    'market_id', r.market_id,
    'preferred_market_text', r.preferred_market_text,
    'country', r.country,
    'currency', r.currency,
    'budget_minor', 0,
    'max_budget_minor', 0,
    'reserved_minor', 0,
    'required_by', null,
    'bargaining_mode', 'sourcer',
    'instructions', null,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'quoted_goods_minor', 0,
    'quoted_sourcer_fee_minor', 0,
    'quoted_delivery_fee_minor', coalesce(r.quoted_delivery_fee_minor, 0),
    'quoted_platform_fee_minor', 0,
    'escrow_minor', 0,
    'actual_goods_minor', null,
    'location_text', case when r.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then r.location_text else null end,
    'location_lat', case when r.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then r.location_lat else null end,
    'location_lng', case when r.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then r.location_lng else null end,
    'market_auto_resolved', r.market_auto_resolved,
    'transporter_id', r.transporter_id,
    'delivery_destination', case when r.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then r.delivery_destination else '{}'::jsonb end
  )
  from public.sourcing_requests r
  where r.transporter_id = auth.uid()
    and r.provider_funded_minor > 0
    and r.status = any(array[
      'FUNDED','PROCUREMENT_IN_PROGRESS','PURCHASED','DELIVERY_PENDING','IN_TRANSIT',
      'DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE',
      'SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED'
    ])
  order by r.updated_at desc;
end
$function$;

create or replace function public.get_transporter_sourcing_request(p_request uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_request public.sourcing_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Not authenticated.' using errcode = '42501'; end if;
  select * into v_request from public.sourcing_requests
  where id = p_request
    and transporter_id = auth.uid()
    and provider_funded_minor > 0
    and status = any(array[
      'FUNDED','PROCUREMENT_IN_PROGRESS','PURCHASED','DELIVERY_PENDING','IN_TRANSIT',
      'DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE',
      'SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED'
    ]);
  if not found then raise exception 'Delivery assignment not found.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'id', v_request.id,
    'client_id', '',
    'client_role', 'buyer',
    'client_name', '',
    'sourcer_id', null,
    'sourcer_name', null,
    'status', v_request.status,
    'category', v_request.category,
    'product_type', v_request.product_type,
    'quantity', v_request.quantity,
    'unit', v_request.unit,
    'attributes', '{}'::jsonb,
    'market_id', v_request.market_id,
    'preferred_market_text', v_request.preferred_market_text,
    'country', v_request.country,
    'currency', v_request.currency,
    'budget_minor', 0,
    'max_budget_minor', 0,
    'reserved_minor', 0,
    'required_by', null,
    'bargaining_mode', 'sourcer',
    'instructions', null,
    'created_at', v_request.created_at,
    'updated_at', v_request.updated_at,
    'quoted_goods_minor', 0,
    'quoted_sourcer_fee_minor', 0,
    'quoted_delivery_fee_minor', coalesce(v_request.quoted_delivery_fee_minor, 0),
    'quoted_platform_fee_minor', 0,
    'escrow_minor', 0,
    'actual_goods_minor', null,
    'location_text', case when v_request.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then v_request.location_text else null end,
    'location_lat', case when v_request.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then v_request.location_lat else null end,
    'location_lng', case when v_request.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then v_request.location_lng else null end,
    'market_auto_resolved', v_request.market_auto_resolved,
    'transporter_id', v_request.transporter_id,
    'delivery_destination', case when v_request.status = any(array['DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','DISPUTED','RESOLVED','REFUNDED']) then v_request.delivery_destination else '{}'::jsonb end
  );
end
$function$;

revoke all on function public.list_transporter_sourcing_requests() from public, anon;
grant execute on function public.list_transporter_sourcing_requests() to authenticated;
revoke all on function public.get_transporter_sourcing_request(uuid) from public, anon;
grant execute on function public.get_transporter_sourcing_request(uuid) to authenticated;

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


-- Atomically apply a sourcing state transition, its event and its audit record.
-- Only service-role Edge Functions may call this; the browser never chooses a status directly.
create or replace function public.transition_sourcing_request(
  p_request_id uuid,
  p_expected_status text,
  p_to_status text,
  p_actor_id uuid,
  p_reason text default null,
  p_metadata jsonb default '{}'::jsonb,
  p_patch jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_before public.sourcing_requests%rowtype;
  v_allowed boolean := false;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_metadata jsonb := coalesce(p_metadata, '{}'::jsonb);
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_patch) <> 'object' or jsonb_typeof(v_metadata) <> 'object' then
    raise exception 'Transition metadata and patch must be JSON objects.' using errcode = '22023';
  end if;
  if (v_patch - array[
    'sourcer_id','actual_goods_minor','purchased_at','delivered_at','receipt_confirmed_at',
    'reserved_minor','escrow_minor','provider_funded_minor','provider_funded_at','provider_refunded_at',
    'quoted_goods_minor','quoted_sourcer_fee_minor','quoted_delivery_fee_minor','quoted_platform_fee_minor'
  ]) <> '{}'::jsonb then
    raise exception 'Unsupported sourcing transition patch field.' using errcode = '22023';
  end if;

  select * into v_before from public.sourcing_requests where id = p_request_id for update;
  if not found or v_before.status <> p_expected_status then
    raise exception 'Sourcing request changed before the transition could be applied.' using errcode = '40001';
  end if;

  v_allowed := case p_expected_status
    when 'DRAFT' then p_to_status = any(array['SUBMITTED','CANCELLED'])
    when 'SUBMITTED' then p_to_status = any(array['MATCHING','CANCELLED'])
    when 'MATCHING' then p_to_status = any(array['SOURCER_OFFERED','EXPIRED','REJECTED','CANCELLED'])
    when 'SOURCER_OFFERED' then p_to_status = any(array['SOURCER_ACCEPTED','MATCHING','EXPIRED','CANCELLED'])
    when 'SOURCER_ACCEPTED' then p_to_status = any(array['VERIFYING','NEGOTIATING','QUOTE_READY','MATCHING','CANCELLED'])
    when 'VERIFYING' then p_to_status = any(array['NEGOTIATING','QUOTE_READY','PROCUREMENT_FAILED','CANCELLED'])
    when 'NEGOTIATING' then p_to_status = any(array['VERIFYING','QUOTE_READY','PROCUREMENT_FAILED','CANCELLED'])
    when 'QUOTE_READY' then p_to_status = any(array['CLIENT_APPROVAL_REQUIRED','NEGOTIATING','CANCELLED'])
    when 'CLIENT_APPROVAL_REQUIRED' then p_to_status = any(array['PAYMENT_PENDING','NEGOTIATING','CANCELLED'])
    when 'PAYMENT_PENDING' then p_to_status = any(array['FUNDED','CANCELLED'])
    when 'FUNDED' then p_to_status = any(array['PROCUREMENT_IN_PROGRESS','REFUNDED'])
    when 'PROCUREMENT_IN_PROGRESS' then p_to_status = any(array['PURCHASED','PROCUREMENT_FAILED','NEGOTIATING'])
    when 'PURCHASED' then p_to_status = 'DELIVERY_PENDING'
    when 'DELIVERY_PENDING' then p_to_status = any(array['IN_TRANSIT','DELIVERY_FAILED'])
    when 'IN_TRANSIT' then p_to_status = any(array['DELIVERED_PENDING_RECEIPT','DELIVERY_FAILED'])
    when 'DELIVERED_PENDING_RECEIPT' then p_to_status = any(array['RECEIPT_CONFIRMED','DISPUTED'])
    when 'RECEIPT_CONFIRMED' then p_to_status = any(array['INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY'])
    when 'INSPECTION_PERIOD_ACTIVE' then p_to_status = any(array['SETTLEMENT_READY','DISPUTED'])
    when 'SETTLEMENT_READY' then p_to_status = any(array['SETTLED','DISPUTED'])
    when 'SETTLED' then p_to_status = 'CLOSED'
    when 'DISPUTED' then p_to_status = any(array['RESOLVED','REFUNDED','SETTLED'])
    when 'PROCUREMENT_FAILED' then p_to_status = 'REFUNDED'
    when 'DELIVERY_FAILED' then p_to_status = any(array['DELIVERY_PENDING','REFUNDED'])
    when 'RESOLVED' then p_to_status = any(array['SETTLED','REFUNDED','CLOSED'])
    when 'REFUNDED' then p_to_status = 'CLOSED'
    else false
  end;
  if not v_allowed then
    raise exception 'Invalid sourcing transition from % to %.', p_expected_status, p_to_status using errcode = 'check_violation';
  end if;
  if p_to_status = any(array['REJECTED','CANCELLED','EXPIRED','DISPUTED','PROCUREMENT_FAILED','DELIVERY_FAILED','REFUNDED','RESOLVED','MATCHING'])
      and coalesce(trim(p_reason), '') = '' then
    raise exception 'A reason is required for this sourcing transition.' using errcode = 'check_violation';
  end if;
  if p_actor_id is not null and not exists (select 1 from auth.users where id = p_actor_id) then
    raise exception 'Transition actor does not exist.' using errcode = 'foreign_key_violation';
  end if;

  update public.sourcing_requests
  set status = p_to_status,
      updated_at = now(),
      sourcer_id = case when v_patch ? 'sourcer_id' then (v_patch->>'sourcer_id')::uuid else sourcer_id end,
      actual_goods_minor = case when v_patch ? 'actual_goods_minor' then (v_patch->>'actual_goods_minor')::bigint else actual_goods_minor end,
      purchased_at = case when v_patch ? 'purchased_at' then (v_patch->>'purchased_at')::timestamptz else purchased_at end,
      delivered_at = case when v_patch ? 'delivered_at' then (v_patch->>'delivered_at')::timestamptz else delivered_at end,
      receipt_confirmed_at = case when v_patch ? 'receipt_confirmed_at' then (v_patch->>'receipt_confirmed_at')::timestamptz else receipt_confirmed_at end,
      reserved_minor = case when v_patch ? 'reserved_minor' then (v_patch->>'reserved_minor')::bigint else reserved_minor end,
      escrow_minor = case when v_patch ? 'escrow_minor' then (v_patch->>'escrow_minor')::bigint else escrow_minor end,
      provider_funded_minor = case when v_patch ? 'provider_funded_minor' then (v_patch->>'provider_funded_minor')::bigint else provider_funded_minor end,
      provider_funded_at = case when v_patch ? 'provider_funded_at' then (v_patch->>'provider_funded_at')::timestamptz else provider_funded_at end,
      provider_refunded_at = case when v_patch ? 'provider_refunded_at' then (v_patch->>'provider_refunded_at')::timestamptz else provider_refunded_at end,
      quoted_goods_minor = case when v_patch ? 'quoted_goods_minor' then (v_patch->>'quoted_goods_minor')::bigint else quoted_goods_minor end,
      quoted_sourcer_fee_minor = case when v_patch ? 'quoted_sourcer_fee_minor' then (v_patch->>'quoted_sourcer_fee_minor')::bigint else quoted_sourcer_fee_minor end,
      quoted_delivery_fee_minor = case when v_patch ? 'quoted_delivery_fee_minor' then (v_patch->>'quoted_delivery_fee_minor')::bigint else quoted_delivery_fee_minor end,
      quoted_platform_fee_minor = case when v_patch ? 'quoted_platform_fee_minor' then (v_patch->>'quoted_platform_fee_minor')::bigint else quoted_platform_fee_minor end
  where id = p_request_id and status = p_expected_status;

  insert into public.sourcing_events(request_id, actor_id, from_status, to_status, reason, metadata)
  values (p_request_id, p_actor_id, p_expected_status, p_to_status, nullif(trim(p_reason), ''), v_metadata);

  insert into public.audit_log(actor_user_id, action, entity_type, entity_id, before_state, after_state)
  values (
    p_actor_id, 'SOURCING_' || p_to_status, 'sourcing_request', p_request_id,
    jsonb_build_object('status', p_expected_status),
    jsonb_build_object('status', p_to_status) || v_patch
  );
end;
$function$;

revoke all on function public.transition_sourcing_request(uuid, text, text, uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.transition_sourcing_request(uuid, text, text, uuid, text, jsonb, jsonb) to service_role;

-- Serialize quote creation and checkout approval on the sourcing request row.
-- This prevents a new quote or transporter change from racing the approved payee allocation.
create or replace function public.submit_sourcing_quote_atomic(
  p_request_id uuid,
  p_actor_id uuid,
  p_proposer_role text,
  p_goods_cost_minor bigint,
  p_sourcer_fee_minor bigint,
  p_delivery_fee_minor bigint,
  p_platform_fee_minor bigint,
  p_charges_minor bigint,
  p_quantity numeric default null,
  p_delivery_terms text default null,
  p_quality_terms text default null,
  p_seller_terms text default null,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_request public.sourcing_requests%rowtype;
  v_last public.sourcing_quotes%rowtype;
  v_quote public.sourcing_quotes%rowtype;
  v_version integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;
  if p_proposer_role is null or p_proposer_role not in ('sourcer', 'client')
      or p_goods_cost_minor is null or p_sourcer_fee_minor is null
      or p_delivery_fee_minor is null or p_platform_fee_minor is null or p_charges_minor is null
      or p_goods_cost_minor < 0 or p_sourcer_fee_minor < 0
      or p_delivery_fee_minor < 0 or p_platform_fee_minor < 0 or p_charges_minor < 0
      or (p_goods_cost_minor::numeric + p_sourcer_fee_minor::numeric + p_delivery_fee_minor::numeric
          + p_platform_fee_minor::numeric + p_charges_minor::numeric) <= 0
      or (p_quantity is not null and p_quantity <= 0)
      or length(coalesce(p_delivery_terms, '')) > 1000
      or length(coalesce(p_quality_terms, '')) > 1000
      or length(coalesce(p_seller_terms, '')) > 1000
      or (p_expires_at is not null and p_expires_at <= now()) then
    raise exception 'Quote values are invalid.' using errcode = '22023';
  end if;
  select * into v_request from public.sourcing_requests where id = p_request_id for update;
  if not found then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if p_actor_id is null or not exists (select 1 from auth.users where id = p_actor_id) then
    raise exception 'Quote actor does not exist.' using errcode = '42501';
  end if;
  if (p_proposer_role = 'sourcer' and v_request.sourcer_id is distinct from p_actor_id)
      or (p_proposer_role = 'client' and v_request.client_id is distinct from p_actor_id) then
    raise exception 'You are not authorized to propose this quote.' using errcode = '42501';
  end if;
  if (p_proposer_role = 'client' and v_request.bargaining_mode = 'sourcer')
      or (p_proposer_role = 'sourcer' and v_request.bargaining_mode = 'client') then
    raise exception 'The other party controls negotiation for this request.' using errcode = '42501';
  end if;
  if v_request.status not in ('SOURCER_ACCEPTED', 'VERIFYING', 'NEGOTIATING', 'QUOTE_READY') then
    raise exception 'A quote cannot be proposed after checkout begins or at this request stage.' using errcode = 'check_violation';
  end if;

  select * into v_last from public.sourcing_quotes
    where request_id = p_request_id order by version desc limit 1;
  v_version := coalesce(v_last.version, 0) + 1;

  insert into public.sourcing_quotes (
    request_id, version, proposed_by, proposer_role,
    goods_cost_minor, sourcer_fee_minor, delivery_fee_minor,
    platform_fee_minor, charges_minor, quantity,
    delivery_terms, quality_terms, seller_terms, expires_at, parent_quote_id
  ) values (
    p_request_id, v_version, p_actor_id, p_proposer_role,
    p_goods_cost_minor, p_sourcer_fee_minor, p_delivery_fee_minor,
    p_platform_fee_minor, p_charges_minor, p_quantity,
    p_delivery_terms, p_quality_terms, p_seller_terms, p_expires_at, v_last.id
  ) returning * into v_quote;

  if p_proposer_role = 'sourcer' and v_request.status <> 'QUOTE_READY' then
    perform public.transition_sourcing_request(
      p_request_id, v_request.status, 'QUOTE_READY', p_actor_id, null,
      jsonb_build_object('quote_id', v_quote.id, 'quote_version', v_quote.version), '{}'::jsonb
    );
  elsif p_proposer_role = 'client' and v_request.status = 'QUOTE_READY' then
    perform public.transition_sourcing_request(
      p_request_id, 'QUOTE_READY', 'NEGOTIATING', p_actor_id, null,
      jsonb_build_object('quote_id', v_quote.id, 'quote_version', v_quote.version), '{}'::jsonb
    );
  end if;

  return jsonb_build_object('quote_id', v_quote.id, 'version', v_quote.version);
end;
$function$;

revoke all on function public.submit_sourcing_quote_atomic(uuid, uuid, text, bigint, bigint, bigint, bigint, bigint, numeric, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.submit_sourcing_quote_atomic(uuid, uuid, text, bigint, bigint, bigint, bigint, bigint, numeric, text, text, text, timestamptz) to service_role;

drop function if exists public.claim_sourcing_quote_for_payment(uuid, uuid, uuid);

create or replace function public.claim_sourcing_quote_for_payment(
  p_request_id uuid,
  p_quote_id uuid,
  p_client_id uuid,
  p_expected_transporter_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_request public.sourcing_requests%rowtype;
  v_quote public.sourcing_quotes%rowtype;
  v_latest_id uuid;
  v_response_decision text;
  v_total_minor numeric;
  v_snapshot jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;
  select * into v_request from public.sourcing_requests where id = p_request_id for update;
  if not found or v_request.client_id is distinct from p_client_id then
    raise exception 'Only the client can approve and fund this sourcing quote.' using errcode = '42501';
  end if;
  if v_request.transporter_id is distinct from p_expected_transporter_id then
    raise exception 'The transporter assignment changed before checkout. Refresh and approve the quote again.' using errcode = '40001';
  end if;
  if v_request.status not in ('QUOTE_READY', 'CLIENT_APPROVAL_REQUIRED', 'PAYMENT_PENDING') then
    raise exception 'This sourcing request is not ready for quote approval.' using errcode = 'check_violation';
  end if;
  select * into v_quote from public.sourcing_quotes
    where id = p_quote_id and request_id = p_request_id;
  if not found or v_quote.proposer_role <> 'sourcer' or v_quote.proposed_by is distinct from v_request.sourcer_id then
    raise exception 'Only the assigned Sourcer quote can be approved.' using errcode = '42501';
  end if;
  select id into v_latest_id from public.sourcing_quotes
    where request_id = p_request_id order by version desc limit 1;
  if v_latest_id is distinct from p_quote_id then
    raise exception 'Only the latest sourcing quote can be approved.' using errcode = '40001';
  end if;
  if v_quote.expires_at is not null and v_quote.expires_at <= now() then
    raise exception 'This sourcing quote has expired.' using errcode = 'check_violation';
  end if;
  if upper(coalesce(v_request.currency, '')) <> 'NGN' then
    raise exception 'EscrowPay sourcing checkout is currently available only in NGN.' using errcode = 'check_violation';
  end if;
  v_total_minor := v_quote.goods_cost_minor::numeric + v_quote.sourcer_fee_minor::numeric
    + v_quote.delivery_fee_minor::numeric + v_quote.platform_fee_minor::numeric + v_quote.charges_minor::numeric;
  if v_total_minor <= 0 or v_total_minor > coalesce(v_request.max_budget_minor, v_request.budget_minor, 0) then
    raise exception 'The approved sourcing quote exceeds the client budget ceiling.' using errcode = 'check_violation';
  end if;
  select decision into v_response_decision from public.sourcing_quote_responses
    where quote_id = p_quote_id and responder_id = p_client_id for update;
  if v_response_decision = 'rejected' then
    raise exception 'This quote was already rejected.' using errcode = 'check_violation';
  end if;

  insert into public.sourcing_quote_responses (quote_id, responder_id, decision, snapshot)
  values (
    p_quote_id, p_client_id, 'accepted',
    jsonb_build_object(
      'version', v_quote.version,
      'goods_cost_minor', v_quote.goods_cost_minor,
      'sourcer_fee_minor', v_quote.sourcer_fee_minor,
      'delivery_fee_minor', v_quote.delivery_fee_minor,
      'platform_fee_minor', v_quote.platform_fee_minor,
      'charges_minor', v_quote.charges_minor,
      'provider', 'escrowpay',
      'payment_model', 'multi_payee'
    )
  )
  on conflict (quote_id, responder_id) do update
    set decision = 'accepted', snapshot = excluded.snapshot;

  v_snapshot := jsonb_build_object(
    'quoted_goods_minor', v_quote.goods_cost_minor,
    'quoted_sourcer_fee_minor', v_quote.sourcer_fee_minor,
    'quoted_delivery_fee_minor', v_quote.delivery_fee_minor,
    'quoted_platform_fee_minor', v_quote.platform_fee_minor + v_quote.charges_minor
  );
  if v_request.status = 'PAYMENT_PENDING' then
    if v_request.quoted_goods_minor is distinct from v_quote.goods_cost_minor
       or v_request.quoted_sourcer_fee_minor is distinct from v_quote.sourcer_fee_minor
       or v_request.quoted_delivery_fee_minor is distinct from v_quote.delivery_fee_minor
       or v_request.quoted_platform_fee_minor is distinct from (v_quote.platform_fee_minor + v_quote.charges_minor) then
      raise exception 'The payment-pending quote snapshot does not match the approved quote.' using errcode = '40001';
    end if;
  elsif v_request.status = 'QUOTE_READY' then
    perform public.transition_sourcing_request(
      p_request_id, 'QUOTE_READY', 'CLIENT_APPROVAL_REQUIRED', p_client_id, null,
      jsonb_build_object('quote_id', v_quote.id, 'quote_version', v_quote.version), v_snapshot
    );
    perform public.transition_sourcing_request(
      p_request_id, 'CLIENT_APPROVAL_REQUIRED', 'PAYMENT_PENDING', p_client_id, null,
      jsonb_build_object('quote_id', v_quote.id, 'quote_version', v_quote.version), '{}'::jsonb
    );
  else
    perform public.transition_sourcing_request(
      p_request_id, 'CLIENT_APPROVAL_REQUIRED', 'PAYMENT_PENDING', p_client_id, null,
      jsonb_build_object('quote_id', v_quote.id, 'quote_version', v_quote.version), v_snapshot
    );
  end if;

  select * into v_request from public.sourcing_requests where id = p_request_id;
  return to_jsonb(v_request);
end;
$function$;

revoke all on function public.claim_sourcing_quote_for_payment(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_sourcing_quote_for_payment(uuid, uuid, uuid, uuid) to service_role;

create unique index if not exists sourcing_quote_responses_quote_responder_uidx
  on public.sourcing_quote_responses (quote_id, responder_id);

-- Report actual transporter claim state without collecting or exposing bank details.
create or replace function public.order_transporter_payout(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_agent uuid;
  v_name text;
  v_managed boolean := false;
  v_claimed_at timestamptz;
  v_claimed boolean := false;
begin
  if v_uid is null then raise exception 'Not authenticated.' using errcode = '42501'; end if;
  select * into v_order from public.orders where id = p_order;
  if not found or (v_uid is distinct from v_order.buyer_id and v_uid is distinct from v_order.seller_id) then
    raise exception 'Order not found.' using errcode = '42501';
  end if;
  v_agent := coalesce(v_order.agent_id, v_order.selected_delivery_agent_id);
  if v_agent is null then return jsonb_build_object('hasTransporter', false); end if;
  select display_name into v_name from public.profiles where id = v_agent;
  select managed, claimed_at into v_managed, v_claimed_at
    from public.agent_profiles where user_id = v_agent;
  if found then
    v_managed := coalesce(v_managed, false);
    v_claimed := not v_managed or v_claimed_at is not null;
  else
    v_managed := false;
    v_claimed := false;
  end if;
  return jsonb_build_object(
    'hasTransporter', true, 'agentId', v_agent, 'name', v_name,
    'managed', v_managed, 'claimed', v_claimed, 'canEnterPayout', false,
    'hasPayout', false, 'bankName', null, 'accountLast4', null,
    'autoPayout', false, 'orderStatus', v_order.status::text,
    'payoutStatus', null, 'payoutNote', null
  );
end
$function$;

revoke all on function public.order_transporter_payout(uuid) from public, anon;
grant execute on function public.order_transporter_payout(uuid) to authenticated, service_role;
