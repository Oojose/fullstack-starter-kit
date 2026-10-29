-- 0019: Delivered != Settled. Inspection-period contract, immutable contract terms, append-only
-- settlements, and an atomic execute_settlement().

-- Refunds need their own payment status (cannot be used in this same transaction; execute_settlement
-- references it only as a runtime literal).
alter type payment_status add value if not exists 'refunded';

-- ---- Contract / inspection columns ------------------------------------------------------------
alter table orders
  add column if not exists inspection_hours int not null default 24 check (inspection_hours between 1 and 720),
  add column if not exists inspection_ends_at timestamptz,
  add column if not exists inspection_agreed_at timestamptz,
  add column if not exists settlement_reason text;

-- Contract terms freeze once the order is FUNDED: nobody (including a buggy function) may rewrite
-- commission, fee payer or inspection length after both sides have committed.
create or replace function orders_contract_immutable() returns trigger language plpgsql as $$
begin
  if old.status in ('FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW','DISPUTED','SETTLED','CLOSED','RESOLVED','REFUNDED') then
    if new.platform_commission_pct is distinct from old.platform_commission_pct
       or new.total is distinct from old.total
       or new.inspection_hours is distinct from old.inspection_hours
    then
      raise exception 'Contract terms are locked once an order is funded.' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_contract_lock on orders;
create trigger orders_contract_lock before update on orders for each row execute function orders_contract_immutable();

-- ---- Append-only settlement ledger -----------------------------------------------------------
create table if not exists settlements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id),      -- one settlement per order, ever
  reason text not null check (reason in ('buyer_agreed','window_expired','dispute_resolved')),
  escrow_minor bigint not null check (escrow_minor >= 0),
  currency text not null,
  created_at timestamptz not null default now()
);
create table if not exists settlement_lines (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references settlements(id),
  role text not null check (role in ('buyer','seller','agent','platform')),
  payee_id uuid references profiles(id),                    -- null for the platform
  amount_minor bigint not null,
  check (role = 'platform' or amount_minor >= 0)            -- only the platform line may be a (subsidy) negative
);
create index if not exists settlement_lines_settlement_idx on settlement_lines(settlement_id);

create or replace function block_ledger_mutation() returns trigger language plpgsql as $$
begin raise exception '% is append-only.', tg_table_name using errcode = 'restrict_violation'; end $$;
drop trigger if exists settlements_append_only on settlements;
create trigger settlements_append_only before update or delete on settlements for each row execute function block_ledger_mutation();
drop trigger if exists settlement_lines_append_only on settlement_lines;
create trigger settlement_lines_append_only before update or delete on settlement_lines for each row execute function block_ledger_mutation();

alter table settlements enable row level security;
alter table settlement_lines enable row level security;
create policy settlements_select_participant on settlements for select using (
  exists (select 1 from orders o where o.id = settlements.order_id
          and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
create policy settlement_lines_select_participant on settlement_lines for select using (
  exists (select 1 from settlements s join orders o on o.id = s.order_id
          where s.id = settlement_lines.settlement_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
-- No insert/update/delete policies: only execute_settlement() (security definer) can write.

-- ---- Atomic settlement ------------------------------------------------------------------------
-- The Edge Function computes allocation with the tested TypeScript engine; this function is the
-- last line of defence: it re-verifies conservation, locks the order row, and performs the
-- ledger insert + status flip + payment release in ONE transaction (all or nothing).
create or replace function execute_settlement(p_order_id uuid, p_reason text, p_escrow_minor bigint, p_lines jsonb, p_final_status text default 'SETTLED')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order orders%rowtype; v_sum bigint; v_id uuid;
begin
  if p_final_status not in ('SETTLED','REFUNDED') then raise exception 'Invalid final status.'; end if;
  select * into v_order from orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_order.status not in ('DELIVERED_PENDING_REVIEW','DISPUTED','RESOLVED') then
    raise exception 'Order is % — not settleable.', v_order.status using errcode = 'check_violation';
  end if;
  select coalesce(sum((l->>'amount_minor')::bigint), 0) into v_sum from jsonb_array_elements(p_lines) l;
  if v_sum <> p_escrow_minor then
    raise exception 'Settlement lines (%) do not equal escrow (%).', v_sum, p_escrow_minor using errcode = 'check_violation';
  end if;

  insert into settlements(order_id, reason, escrow_minor, currency) values (p_order_id, p_reason, p_escrow_minor, v_order.currency) returning id into v_id;
  insert into settlement_lines(settlement_id, role, payee_id, amount_minor)
    select v_id, l->>'role', nullif(l->>'payee_id','')::uuid, (l->>'amount_minor')::bigint from jsonb_array_elements(p_lines) l;

  update orders set status = p_final_status::order_status, settled_at = now(), settlement_reason = p_reason where id = p_order_id;
  update payments set status = (case when p_final_status = 'REFUNDED' then 'refunded' else 'settled' end)::payment_status, settled_at = now() where order_id = p_order_id and status in ('pending','processing');
  return v_id;
end $$;
revoke all on function execute_settlement(uuid, text, bigint, jsonb, text) from public, anon, authenticated;

-- Rebuild the view so the new columns are exposed (select o.* freezes at creation).
drop view if exists order_summaries;
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o join profiles b on b.id = o.buyer_id join profiles s on s.id = o.seller_id;
