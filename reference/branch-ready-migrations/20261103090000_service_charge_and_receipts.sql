-- Service charge, "first deal free", and itemised receipts.
--
-- HOW THE CHARGE WORKS (kept deliberately simple and visible):
--   * One service charge: platform_commission_configs.commission_pct (admin-tunable; 3.55% from this migration) of the deal value. It is taken from the SELLER's payout at settlement,
--     never from the deposit, so a cancelled, refunded or fully-refunded order costs nobody a TES fee. The buyer pays the deal value plus their share of delivery only.
--   * The rate is snapshotted on the order at creation (orders.platform_commission_pct) and frozen at funding, as before. Nothing here changes how settlement allocates.
--   * First deal free (DoorDash-style): a seller's first order that reaches a completed state carries a 0% service charge. It is decided by a BEFORE INSERT trigger on
--     orders so every way an order can be created (create-order, accept-deal, a claimed broadcast) is covered by one rule. A cancelled / rejected / refunded first order
--     does not use the waiver up. An admin can switch the promotion off with platform_commission_configs.first_deal_free.
--   * Receipts: one row per party per order, written by the server when funds are released (see _shared/receipts.ts). Parties can read only their own.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

alter table platform_commission_configs add column if not exists first_deal_free boolean not null default true;

-- New standard rate: 3.55% (was 5%). Rates are versioned, so the old row is kept (inactive) as history. Orders already created keep the rate they were created with.
do $$ begin
  if not exists (select 1 from platform_commission_configs where is_active and commission_pct = 3.55) then
    update platform_commission_configs set is_active = false where is_active;
    insert into platform_commission_configs (commission_pct, is_active, note) values (3.55, true, 'Standard service charge from 3 Nov 2026.');
  end if;
end $$;
alter table orders alter column platform_commission_pct set default 3.55;
alter table orders add column if not exists fee_waiver text check (fee_waiver in ('first_deal'));

-- Can this seller still use the first-deal waiver? True when the promotion is on and the seller has neither completed a deal nor got a live order that already holds it.
create or replace function public._first_deal_waiver_available(p_seller uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select first_deal_free from platform_commission_configs where is_active limit 1), true)
     and p_seller is not null
     and not exists (
       select 1 from orders o
       where o.seller_id = p_seller
         and (o.status in ('SETTLED', 'CLOSED', 'RESOLVED')
              or (o.fee_waiver = 'first_deal' and o.status not in ('DRAFT', 'REJECTED', 'CANCELLED', 'REFUNDED')))
     );
$$;

create or replace function public.orders_apply_first_deal_waiver() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.seller_id is null or new.buyer_id is not distinct from new.seller_id then return new; end if;
  -- One decision at a time per seller, so two orders created in the same instant cannot both take the waiver.
  perform pg_advisory_xact_lock(hashtextextended('first_deal:' || new.seller_id::text, 0));
  if public._first_deal_waiver_available(new.seller_id) then
    new.platform_commission_pct := 0;
    new.fee_waiver := 'first_deal';
  end if;
  return new;
end $$;
drop trigger if exists orders_first_deal_waiver on orders;
create trigger orders_first_deal_waiver before insert on orders for each row execute function public.orders_apply_first_deal_waiver();

-- What the signed-in person will be charged as a seller, for display before they accept anything. Reveals nothing about anyone else.
create or replace function public.my_service_charge() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_pct numeric;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;
  select commission_pct into v_pct from platform_commission_configs where is_active limit 1;
  return jsonb_build_object('commissionPct', coalesce(v_pct, 3.55), 'firstDealFree', public._first_deal_waiver_available(v_uid));
end $$;

-- The order screen reads the waiver through order_extras (the view built for per-order extras, migration 0030). Same definition, one column added at the END so existing
-- columns keep their positions: `create or replace view` allows exactly that.
create or replace view order_extras with (security_invoker = true) as
select o.id as order_id,
  coalesce((select sum(i.quantity) from order_items i where i.order_id = o.id), 1) as quantity,
  o.delivery_requirements, o.special_handling_instructions as special_handling,
  o.delivery_latitude, o.delivery_longitude,
  (select to_jsonb(e) - 'photo_path' from (select condition, quantity_delivered, recipient_name, note, (signature_data is not null) as has_signature, signature_data, evidence, latitude, longitude, location_accuracy_m, created_at as recorded_at from delivery_evidence d where d.order_id = o.id limit 1) e) as handover,
  (select to_jsonb(r) from (select quantity_confirmed, condition, note, confirmed_at as recorded_at from delivery_receipt_confirmations c where c.order_id = o.id limit 1) r) as receipt,
  o.fee_waiver
from orders o;

-- ------------------------------------------------------------------ receipts
create sequence if not exists receipt_number_seq;
create or replace function public.next_receipt_no() returns text language sql security definer set search_path = public as $$
  select 'TES-' || to_char(now() at time zone 'utc', 'YYYY') || '-' || lpad(nextval('receipt_number_seq')::text, 6, '0');
$$;

create table if not exists receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  order_id uuid not null references orders(id) on delete restrict,
  user_id uuid not null references profiles(id) on delete restrict,
  role text not null check (role in ('buyer', 'seller', 'delivery_agent', 'deal_agent')),
  currency text not null,
  lines jsonb not null,                       -- itemised: [{ key, label, amountMinor, kind }] — amounts are minor units (kobo)
  total_minor bigint not null check (total_minor >= 0),   -- buyer: total paid; everyone else: total received
  fee_waiver text,
  issued_at timestamptz not null default now(),
  emailed_at timestamptz,
  email_attempts int not null default 0,
  last_email_error text,
  unique (order_id, user_id, role)            -- issuing twice (a retried settlement) is a no-op
);
GRANT SELECT ON public.receipts TO authenticated;
GRANT ALL ON public.receipts TO service_role;

create index if not exists receipts_user_issued_idx on receipts (user_id, issued_at desc);
create index if not exists receipts_unsent_idx on receipts (issued_at) where emailed_at is null;

alter table receipts enable row level security;
drop policy if exists receipts_select_own on receipts;
create policy receipts_select_own on receipts for select to authenticated using (user_id = (select auth.uid()));
revoke all on receipts from anon;
revoke insert, update, delete on receipts from authenticated;   -- only the server (service role) issues receipts

grant execute on function public.my_service_charge() to authenticated, service_role;
grant execute on function public.next_receipt_no() to service_role;
grant execute on function public._first_deal_waiver_available(uuid) to service_role;

-- Checks (branch):
--   1. As a brand-new seller, create two orders: the first has platform_commission_pct = 0 and fee_waiver = 'first_deal'; the second has the active rate and no waiver.
--   2. Cancel the first before it is funded, then create another: the new one takes the waiver. Settle a first order, then create another: it is charged the full rate.
--   3. rpc/my_service_charge as that seller -> { commissionPct: 5, firstDealFree: true } before the first order, false after.
--   4. select fee_waiver from order_extras where order_id = '<the first order>' -> 'first_deal'.
--   5. As a buyer, select * from receipts -> only your own rows; insert into receipts -> permission denied.
-- Rollback: drop trigger orders_first_deal_waiver on orders; drop function orders_apply_first_deal_waiver, _first_deal_waiver_available, my_service_charge, next_receipt_no;
--           drop table receipts; alter table orders drop column fee_waiver; alter table platform_commission_configs drop column first_deal_free;
