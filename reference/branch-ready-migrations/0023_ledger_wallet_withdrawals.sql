-- 0023: immutable double-entry ledger, wallet balances, reservations, payout profiles, withdrawals,
-- idempotency keys and scheduled jobs. Spec §10, §13, §19, §35, §47. Money is bigint MINOR units everywhere.

create table if not exists financial_ledger (
  id uuid primary key default gen_random_uuid(),
  transaction_ref uuid not null,
  account text not null,
  user_id uuid references profiles(id),
  order_id uuid references orders(id),
  sourcing_request_id uuid,
  deal_id uuid references deals(id),
  settlement_id uuid references settlements(id),
  entry_type text not null check (entry_type in ('buyer_funding','escrow_reservation','seller_payout','deal_agent_commission','delivery_agent_fee','sourcer_service_fee','platform_fee','refund','adjustment','withdrawal','withdrawal_fee','withdrawal_hold','withdrawal_release','wallet_topup','wallet_reservation','reservation_release')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  direction text not null check (direction in ('debit','credit')),
  status text not null default 'posted' check (status in ('posted','reversed')),
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}',
  idempotency_key text not null unique
);
create index if not exists ledger_account_idx on financial_ledger(account);
create index if not exists ledger_user_idx on financial_ledger(user_id, currency);
create index if not exists ledger_order_idx on financial_ledger(order_id);
create index if not exists ledger_txn_idx on financial_ledger(transaction_ref);
create trigger ledger_append_only before update or delete on financial_ledger for each row execute function block_ledger_mutation();
alter table financial_ledger enable row level security;
create policy ledger_owner_select on financial_ledger for select using (user_id = auth.uid());   -- no write policies: functions only

-- Post ONE transfer (a debit row + a credit row) atomically. Idempotent per key; user/escrow accounts can't go negative.
create or replace function ledger_post_transfer(
  p_from text, p_to text, p_amount bigint, p_currency text, p_type text, p_key text,
  p_order uuid default null, p_sourcing uuid default null, p_deal uuid default null, p_settlement uuid default null, p_meta jsonb default '{}'
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_ref uuid; v_bal bigint;
begin
  select transaction_ref into v_ref from financial_ledger where idempotency_key = p_key || ':d';
  if found then return v_ref; end if;
  if p_amount <= 0 then raise exception 'Transfer amount must be positive.'; end if;
  if p_from = p_to then raise exception 'A transfer needs two different accounts.'; end if;
  perform pg_advisory_xact_lock(hashtext(p_from));
  if p_from like 'user\_%' escape '\' or p_from like 'escrow:%' then
    select coalesce(sum(case direction when 'credit' then amount_minor else -amount_minor end), 0) into v_bal
      from financial_ledger where account = p_from and currency = p_currency and status = 'posted';
    if v_bal < p_amount then raise exception 'Insufficient funds in %.', split_part(p_from, ':', 1) using errcode = 'check_violation'; end if;
  end if;
  v_ref := gen_random_uuid();
  insert into financial_ledger(transaction_ref, account, user_id, order_id, sourcing_request_id, deal_id, settlement_id, entry_type, amount_minor, currency, direction, metadata, idempotency_key)
  values
   (v_ref, p_from, case when p_from like 'user\_%' escape '\' then split_part(p_from, ':', 2)::uuid end, p_order, p_sourcing, p_deal, p_settlement, p_type, p_amount, p_currency, 'debit',  p_meta, p_key || ':d'),
   (v_ref, p_to,   case when p_to   like 'user\_%' escape '\' then split_part(p_to,   ':', 2)::uuid end, p_order, p_sourcing, p_deal, p_settlement, p_type, p_amount, p_currency, 'credit', p_meta, p_key || ':c');
  return v_ref;
end $$;
revoke all on function ledger_post_transfer(text,text,bigint,text,text,text,uuid,uuid,uuid,uuid,jsonb) from public, anon, authenticated;

create or replace view wallet_balances with (security_invoker = true) as
select user_id, currency,
  coalesce(sum(case when account like 'user\_available:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as available_minor,
  coalesce(sum(case when account like 'user\_reserved:%'  escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as reserved_minor,
  coalesce(sum(case when account like 'user\_pending:%'   escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as pending_minor,
  coalesce(sum(case when account like 'user\_pending:%'   escape '\' and entry_type = 'withdrawal' and direction = 'debit' then amount_minor end), 0) as withdrawn_minor
from financial_ledger where user_id is not null and status = 'posted' group by user_id, currency;

-- Funding an order's escrow from an outside rail (called by deposit-funds and pay-delivery-fee-share).
create or replace function record_order_funding(p_order uuid, p_amount bigint, p_currency text, p_rail text, p_key text)
returns uuid language sql security definer set search_path = public as $$
  select ledger_post_transfer('external_bank', 'escrow:' || p_order::text, p_amount, p_currency, 'buyer_funding', 'fund:' || p_key, p_order, null, null, null, jsonb_build_object('rail', p_rail));
$$;
revoke all on function record_order_funding(uuid,bigint,text,text,text) from public, anon, authenticated;

-- Backfill: open orders that already hold escrowed money get their funding entry.
do $$ declare r record; begin
  for r in select p.order_id, p.id as pay_id, (p.amount * 100)::bigint as minor, p.currency, p.rail::text as rail
           from payments p join orders o on o.id = p.order_id
           where p.status = 'processing' and o.status in ('APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW','DISPUTED','RESOLVED')
  loop perform record_order_funding(r.order_id, r.minor, r.currency, r.rail, r.pay_id::text); end loop;
end $$;

-- Settlements may now pay deal agents / delivery agents / sourcers and refund buyers, with more release reasons.
alter table settlements drop constraint if exists settlements_reason_check;
alter table settlements add constraint settlements_reason_check check (reason in ('buyer_agreed','window_expired','receipt_confirmed','dispute_resolved'));
alter table settlement_lines drop constraint if exists settlement_lines_role_check;
alter table settlement_lines add constraint settlement_lines_role_check check (role in ('buyer','seller','agent','delivery_agent','deal_agent','sourcer','platform'));

-- execute_settlement: same contract as 0019 + (a) buyer fee share must be paid, (b) every line is posted to the ledger in the SAME transaction.
create or replace function execute_settlement(p_order_id uuid, p_reason text, p_escrow_minor bigint, p_lines jsonb, p_final_status text default 'SETTLED')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_order orders%rowtype; v_sum bigint; v_id uuid; l jsonb; v_to text; v_type text; v_role text;
begin
  if p_final_status not in ('SETTLED','REFUNDED') then raise exception 'Invalid final status.'; end if;
  select * into v_order from orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_order.status not in ('DELIVERED_PENDING_REVIEW','DISPUTED','RESOLVED') then
    raise exception 'Order is % — not settleable.', v_order.status using errcode = 'check_violation';
  end if;
  if p_reason <> 'dispute_resolved' and v_order.receipt_confirmed_at is null then
    raise exception 'Funds cannot be released before the buyer confirms receipt.' using errcode = 'check_violation';
  end if;
  if coalesce(v_order.delivery_fee, 0) > 0 and v_order.fee_payer in ('buyer_pays','split') and v_order.fee_share_paid_at is null then
    raise exception 'The buyer has not paid their share of the delivery fee.' using errcode = 'check_violation';
  end if;
  select coalesce(sum((x->>'amount_minor')::bigint), 0) into v_sum from jsonb_array_elements(p_lines) x;
  if v_sum <> p_escrow_minor then raise exception 'Settlement lines (%) do not equal escrow (%).', v_sum, p_escrow_minor using errcode = 'check_violation'; end if;

  insert into settlements(order_id, reason, escrow_minor, currency) values (p_order_id, p_reason, p_escrow_minor, v_order.currency) returning id into v_id;
  insert into settlement_lines(settlement_id, role, payee_id, amount_minor)
    select v_id, x->>'role', nullif(x->>'payee_id','')::uuid, (x->>'amount_minor')::bigint from jsonb_array_elements(p_lines) x;

  for l in select * from jsonb_array_elements(p_lines) loop
    continue when (l->>'amount_minor')::bigint <= 0;
    v_role := l->>'role';
    v_to := case when v_role = 'platform' then 'platform_revenue' else 'user_available:' || (l->>'payee_id') end;
    v_type := case v_role when 'seller' then 'seller_payout' when 'deal_agent' then 'deal_agent_commission' when 'agent' then 'delivery_agent_fee'
                          when 'delivery_agent' then 'delivery_agent_fee' when 'sourcer' then 'sourcer_service_fee' when 'buyer' then 'refund' else 'platform_fee' end;
    perform ledger_post_transfer('escrow:' || p_order_id::text, v_to, (l->>'amount_minor')::bigint, v_order.currency, v_type,
                                 'settle:' || v_id::text || ':' || v_role, p_order_id, null, null, v_id);
  end loop;

  update orders set status = p_final_status::order_status, settled_at = now(), settlement_reason = p_reason where id = p_order_id;
  update payments set status = (case when p_final_status = 'REFUNDED' then 'refunded' else 'settled' end)::payment_status, settled_at = now()
    where order_id = p_order_id and status in ('pending','processing');
  return v_id;
end $$;
revoke all on function execute_settlement(uuid, text, bigint, jsonb, text) from public, anon, authenticated;

create table if not exists payout_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  account_holder_name text not null, bank_name text not null, account_identifier text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'), country text not null check (country ~ '^[A-Z]{2}$'),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','pending','verified','rejected')),
  verified_at timestamptz, is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists payout_one_default on payout_profiles(user_id) where is_default;
-- The owner can add/edit details but can never mark their own account verified.
create or replace function payout_profile_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.verification_status := 'unverified'; new.verified_at := null;
  elsif auth.uid() is not null and (new.verification_status is distinct from old.verification_status or new.verified_at is distinct from old.verified_at) then
    raise exception 'Only TES operations can verify a payout account.' using errcode = 'insufficient_privilege';
  elsif new.account_identifier is distinct from old.account_identifier or new.account_holder_name is distinct from old.account_holder_name then
    new.verification_status := 'unverified'; new.verified_at := null;       -- changing the account re-triggers verification
  end if;
  return new;
end $$;
create trigger payout_profile_guard_trg before insert or update on payout_profiles for each row execute function payout_profile_guard();
alter table payout_profiles enable row level security;
create policy payout_owner on payout_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  payout_profile_id uuid not null references payout_profiles(id),
  amount_minor bigint not null check (amount_minor > 0), currency text not null,
  status text not null default 'requested' check (status in ('requested','processing','completed','failed','rejected')),
  idempotency_key text not null, provider_ref text, failure_reason text,
  requested_at timestamptz not null default now(), processed_at timestamptz, completed_at timestamptz,
  unique (user_id, idempotency_key)
);
alter table withdrawal_requests enable row level security;
create policy withdrawal_owner_select on withdrawal_requests for select using (user_id = auth.uid());

create table if not exists wallet_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id), amount_minor bigint not null check (amount_minor > 0), currency text not null,
  purpose text not null check (purpose in ('sourcing_request')), sourcing_request_id uuid,
  status text not null default 'active' check (status in ('active','released','consumed')),
  created_at timestamptz not null default now(), closed_at timestamptz
);
alter table wallet_reservations enable row level security;
create policy reservation_owner_select on wallet_reservations for select using (user_id = auth.uid());

create table if not exists idempotency_keys (
  key text not null, scope text not null, user_id uuid, response jsonb, created_at timestamptz not null default now(), primary key (scope, key)
);
GRANT ALL ON public.idempotency_keys TO service_role;

create table if not exists scheduled_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null check (job_type in ('inspection_release','offer_expiry','sourcing_expiry')),
  run_at timestamptz not null, status text not null default 'pending' check (status in ('pending','running','done','failed')),
  payload jsonb not null default '{}', idempotency_key text not null unique, attempts int not null default 0, last_error text,
  created_at timestamptz not null default now()
);
create index if not exists scheduled_jobs_due on scheduled_jobs(run_at) where status = 'pending';
alter table idempotency_keys enable row level security;
alter table scheduled_jobs enable row level security;   -- service role only
