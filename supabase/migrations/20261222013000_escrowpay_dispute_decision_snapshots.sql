-- Immutable dispute decisions and accurate admin-side sourcing settlement previews.
-- This migration adds no test or seed data and does not move provider funds.

alter table public.orders
  add column if not exists marketplace_resolution_seller_percent smallint,
  add column if not exists marketplace_resolution_note text,
  add column if not exists marketplace_resolution_decided_by uuid references auth.users(id) on delete set null,
  add column if not exists marketplace_resolution_decided_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_marketplace_resolution_seller_percent_check'
  ) then
    alter table public.orders
      add constraint orders_marketplace_resolution_seller_percent_check
      check (marketplace_resolution_seller_percent is null
        or marketplace_resolution_seller_percent in (0, 100)) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_marketplace_resolution_note_length_check'
  ) then
    alter table public.orders
      add constraint orders_marketplace_resolution_note_length_check
      check (marketplace_resolution_note is null
        or length(marketplace_resolution_note) <= 2000) not valid;
  end if;
end
$$;

alter table public.orders
  validate constraint orders_marketplace_resolution_seller_percent_check;
alter table public.orders
  validate constraint orders_marketplace_resolution_note_length_check;

comment on column public.orders.marketplace_resolution_seller_percent is
  'Immutable dispute outcome: 0 refunds the buyer, 100 releases the seller-side payees. Intermediate order splits remain disabled pending provider sandbox validation.';
comment on column public.orders.marketplace_resolution_note is
  'Immutable admin decision note captured before provider operations.';
comment on column public.orders.marketplace_resolution_decided_by is
  'Platform administrator who recorded the immutable dispute decision.';
comment on column public.orders.marketplace_resolution_decided_at is
  'Timestamp when the immutable dispute decision was recorded.';

create or replace function public.prevent_order_dispute_decision_mutation()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
  if old.marketplace_resolution_seller_percent is not null and (
    new.marketplace_resolution_seller_percent is distinct from old.marketplace_resolution_seller_percent
    or new.marketplace_resolution_note is distinct from old.marketplace_resolution_note
    or new.marketplace_resolution_decided_by is distinct from old.marketplace_resolution_decided_by
    or new.marketplace_resolution_decided_at is distinct from old.marketplace_resolution_decided_at
  ) then
    raise exception 'A recorded dispute decision is immutable. Use a separately audited correction workflow.'
      using errcode = 'check_violation';
  end if;

  if old.marketplace_resolution_seller_percent is null
      and new.marketplace_resolution_seller_percent is not null
      and (new.status <> 'DISPUTED'
        or new.marketplace_resolution_seller_percent not in (0, 100)
        or coalesce(length(trim(new.marketplace_resolution_note)), 0) = 0
        or new.marketplace_resolution_decided_by is null
        or new.marketplace_resolution_decided_at is null
        or (new.marketplace_resolution_seller_percent = 0
          and new.marketplace_resolution_status <> 'approved_for_provider_refund')
        or (new.marketplace_resolution_seller_percent = 100
          and new.marketplace_resolution_status <> 'closed_no_refund')) then
    raise exception 'A dispute decision must be complete and recorded while the order is disputed.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

revoke all on function public.prevent_order_dispute_decision_mutation() from public, anon;
grant execute on function public.prevent_order_dispute_decision_mutation() to authenticated, service_role;

drop trigger if exists orders_prevent_dispute_decision_mutation on public.orders;
create trigger orders_prevent_dispute_decision_mutation
before update on public.orders
for each row execute function public.prevent_order_dispute_decision_mutation();

-- The decision endpoint and the UI can safely retry the same immutable outcome.
create or replace function public.admin_order_dispute_decision(p_order_id uuid)
returns table (
  resolution_status text,
  seller_percent smallint,
  resolution_note text,
  decided_at timestamptz
)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_platform_admin();
  return query
    select o.marketplace_resolution_status,
           o.marketplace_resolution_seller_percent,
           o.marketplace_resolution_note,
           o.marketplace_resolution_decided_at
    from public.orders o
    where o.id = p_order_id;
end;
$function$;

revoke all on function public.admin_order_dispute_decision(uuid) from public, anon;
grant execute on function public.admin_order_dispute_decision(uuid) to authenticated, service_role;

-- Accurate payee-level figures for the admin sourcing-dispute preview.
create or replace function public.admin_sourcing_dispute_facts()
returns table (
  request_id uuid,
  sourcer_amount_minor bigint,
  delivery_agent_amount_minor bigint,
  platform_amount_minor bigint,
  delivery_completed boolean,
  sourcer_percent smallint,
  resolution_note text,
  sourcer_settlement_minor bigint,
  delivery_settlement_minor bigint,
  decision_conflict boolean
)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_platform_admin();
  return query
    select r.id,
      coalesce(sum(p.amount_minor) filter (where p.payee_role = 'sourcer'), 0)::bigint,
      coalesce(sum(p.amount_minor) filter (where p.payee_role = 'delivery_agent'), 0)::bigint,
      coalesce(sum(p.amount_minor) filter (where p.payee_role = 'platform'), 0)::bigint,
      (r.delivered_at is not null or r.receipt_confirmed_at is not null),
      max(case when p.provider_metadata->>'settlement_type' = 'dispute'
        and p.provider_metadata->>'sourcer_percent' ~ '^[0-9]+$'
        then (p.provider_metadata->>'sourcer_percent')::smallint end),
      max(case when p.provider_metadata->>'settlement_type' = 'dispute'
        then p.provider_metadata->>'resolution_note' end),
      max(case when p.provider_metadata->>'settlement_type' = 'dispute'
        and p.provider_metadata->>'sourcer_settlement_minor' ~ '^[0-9]+$'
        then (p.provider_metadata->>'sourcer_settlement_minor')::bigint end),
      max(case when p.provider_metadata->>'settlement_type' = 'dispute'
        and p.provider_metadata->>'delivery_settlement_minor' ~ '^[0-9]+$'
        then (p.provider_metadata->>'delivery_settlement_minor')::bigint end),
      (
        count(distinct p.provider_metadata->>'settlement_type') filter (where p.provider_metadata->>'settlement_type' is not null) > 1
        or count(distinct p.provider_metadata->>'sourcer_percent') filter (where p.provider_metadata->>'settlement_type' = 'dispute') > 1
        or count(distinct p.provider_metadata->>'resolution_note') filter (where p.provider_metadata->>'settlement_type' = 'dispute') > 1
        or count(distinct p.provider_metadata->>'sourcer_settlement_minor') filter (where p.provider_metadata->>'settlement_type' = 'dispute') > 1
        or count(distinct p.provider_metadata->>'delivery_settlement_minor') filter (where p.provider_metadata->>'settlement_type' = 'dispute') > 1
      )
    from public.sourcing_requests r
    left join public.sourcing_provider_payments p on p.request_id = r.id
    where r.status = 'DISPUTED'
    group by r.id, r.delivered_at, r.receipt_confirmed_at;
end;
$function$;

revoke all on function public.admin_sourcing_dispute_facts() from public, anon;
grant execute on function public.admin_sourcing_dispute_facts() to authenticated, service_role;

