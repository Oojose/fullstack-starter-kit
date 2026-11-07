-- 0051: deposits and wallet visibility.
-- Money enters a wallet only through deposit_record(), which is callable by the server alone, requires the provider-verified flag,
-- is idempotent per provider reference, and posts through the ledger. Large or odd deposits are held for a finance operator.

create table if not exists virtual_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null,
  country text not null references countries(iso2),
  currency text not null references currencies(code),
  account_number text,
  bank_name text,
  account_name text,
  provider_ref text,
  status text not null default 'requested' check (status in ('requested','active','failed','closed')),
  created_at timestamptz not null default now(),
  unique (user_id, provider, currency)
);
alter table virtual_accounts enable row level security;
create policy virtual_accounts_own on virtual_accounts for select using (user_id = auth.uid());

create table if not exists deposit_settings (
  id boolean primary key default true check (id),
  review_threshold_minor bigint not null default 50000000 check (review_threshold_minor > 0),   -- 500,000 in major units
  daily_limit_minor bigint check (daily_limit_minor is null or daily_limit_minor > 0)
);
insert into deposit_settings default values on conflict do nothing;
alter table deposit_settings enable row level security;
create policy deposit_settings_read on deposit_settings for select using (auth.uid() is not null);

create table if not exists wallet_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  source text not null check (source in ('checkout','virtual_account','manual_adjustment')),
  provider text not null,
  provider_ref text not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending','held','credited','rejected')),
  hold_reason text,
  payer_name text,
  decided_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  credited_at timestamptz,
  unique (provider, provider_ref)
);
create index if not exists wallet_deposits_user_idx on wallet_deposits(user_id, created_at desc);
alter table wallet_deposits enable row level security;
create policy wallet_deposits_own on wallet_deposits for select using (user_id = auth.uid());

-- Server only. p_verified must be the result of the independent server-to-server verification, never the webhook body alone.
create or replace function deposit_record(p_provider text, p_ref text, p_user uuid, p_source text, p_amount bigint, p_currency text, p_verified boolean, p_payer text default null)
returns text language plpgsql security definer set search_path = public as $$
declare d wallet_deposits; s deposit_settings; v_today bigint; v_reason text; v_country text; v_cur_ok boolean;
begin
  if not coalesce(p_verified, false) then return 'not_verified'; end if;
  if p_source not in ('checkout','virtual_account') then raise exception 'Unknown deposit source.'; end if;
  select * into d from wallet_deposits where provider = p_provider and provider_ref = p_ref;
  if found then return case d.status when 'credited' then 'duplicate_ignored' else d.status end; end if;
  if not exists (select 1 from profiles where id = p_user) then return 'unknown_user'; end if;
  select * into s from deposit_settings;
  select coalesce(country, 'NG') into v_country from profiles where id = p_user;
  select exists (select 1 from currencies where code = p_currency and enabled) into v_cur_ok;
  if not v_cur_ok then v_reason := 'currency_not_enabled';
  elsif p_amount >= s.review_threshold_minor then v_reason := 'above_review_threshold';
  elsif s.daily_limit_minor is not null then
    select coalesce(sum(amount_minor), 0) into v_today from wallet_deposits where user_id = p_user and currency = p_currency and status = 'credited' and created_at > now() - interval '24 hours';
    if v_today + p_amount > s.daily_limit_minor then v_reason := 'daily_limit'; end if;
  end if;
  if v_reason is not null then
    insert into wallet_deposits (user_id, source, provider, provider_ref, amount_minor, currency, status, hold_reason, payer_name) values (p_user, p_source, p_provider, p_ref, p_amount, p_currency, 'held', v_reason, p_payer);
    perform _notify(p_user, 'deposit_held', 'Deposit under review', 'We received your deposit and are reviewing it before it appears in your wallet.');
    return 'held';
  end if;
  perform ledger_post_transfer('external_bank', 'user_available:' || p_user, p_amount, p_currency, 'wallet_topup', 'deposit:' || p_provider || ':' || p_ref, null, null, null, null, jsonb_build_object('provider', p_provider, 'reference', p_ref, 'source', p_source));
  insert into wallet_deposits (user_id, source, provider, provider_ref, amount_minor, currency, status, payer_name, credited_at) values (p_user, p_source, p_provider, p_ref, p_amount, p_currency, 'credited', p_payer, now());
  perform _notify(p_user, 'payment_settled', 'Deposit received', 'Your deposit was added to your wallet.');
  return 'credited';
end $$;
revoke all on function deposit_record(text, text, uuid, text, bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function deposit_record(text, text, uuid, text, bigint, text, boolean, text) to service_role;

-- A finance operator releases or rejects a held deposit. The ledger posts only on release.
create or replace function deposit_decide(p_deposit uuid, p_release boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare d wallet_deposits;
begin
  perform assert_staff(array['finance_operator']);
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  select * into d from wallet_deposits where id = p_deposit for update;
  if not found then raise exception 'Deposit not found.'; end if;
  if d.status <> 'held' then raise exception 'Only a held deposit can be decided.' using errcode = 'check_violation'; end if;
  if d.user_id = auth.uid() then raise exception 'You can''t decide a deposit to your own wallet.' using errcode = 'insufficient_privilege'; end if;
  if p_release then
    perform ledger_post_transfer('external_bank', 'user_available:' || d.user_id, d.amount_minor, d.currency, 'wallet_topup', 'deposit:' || d.provider || ':' || d.provider_ref, null, null, null, null, jsonb_build_object('provider', d.provider, 'reference', d.provider_ref, 'released_by', auth.uid()));
    update wallet_deposits set status = 'credited', credited_at = now(), decided_by = auth.uid() where id = p_deposit;
    perform _notify(d.user_id, 'payment_settled', 'Deposit received', 'Your deposit was added to your wallet.');
  else
    update wallet_deposits set status = 'rejected', decided_by = auth.uid() where id = p_deposit;
    perform _notify(d.user_id, 'deposit_rejected', 'Deposit not accepted', 'We could not accept a deposit. Support will contact you about returning the funds.');
  end if;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata) values (auth.uid(), case when p_release then 'DEPOSIT_RELEASED' else 'DEPOSIT_REJECTED' end, 'wallet_deposit', p_deposit, jsonb_build_object('note', p_note));
end $$;
grant execute on function deposit_decide(uuid, boolean, text) to authenticated;

create or replace function deposit_list_held(p_limit int default 50) returns setof wallet_deposits language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['finance_operator']);
  return query select * from wallet_deposits where status = 'held' order by created_at limit least(greatest(p_limit, 1), 200);
end $$;
grant execute on function deposit_list_held(int) to authenticated;

-- What a person sees: spendable money, money set aside, money in motion, and money tied up in open disputes.
create or replace function wallet_summary() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  return jsonb_build_object('balances', (select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'available_minor', b.available_minor, 'reserved_minor', b.reserved_minor, 'pending_minor', b.pending_minor)), '[]')
      from (select currency,
        coalesce(sum(case when account like 'user\_available:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as available_minor,
        coalesce(sum(case when account like 'user\_reserved:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as reserved_minor,
        coalesce(sum(case when account like 'user\_pending:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as pending_minor
        from financial_ledger where user_id = v_uid and status = 'posted' group by currency) b),
    'pending_deposits', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'amount_minor', d.amount_minor, 'currency', d.currency, 'status', d.status, 'created_at', d.created_at)), '[]') from wallet_deposits d where d.user_id = v_uid and d.status in ('pending','held')),
    'pending_withdrawals', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'amount_minor', w.amount_minor, 'currency', w.currency, 'status', w.status, 'requested_at', w.requested_at)), '[]') from withdrawal_requests w where w.user_id = v_uid and w.status in ('requested','processing')),
    'under_dispute', (select coalesce(jsonb_agg(jsonb_build_object('dispute_id', x.id, 'ref', x.ref, 'amount_minor', x.amount_minor, 'currency', x.currency, 'status', x.status)), '[]')
      from disputes x join dispute_participants p on p.dispute_id = x.id and p.user_id = v_uid where x.status not in ('resolved','withdrawn','closed') and x.amount_minor is not null),
    'virtual_accounts', (select coalesce(jsonb_agg(jsonb_build_object('currency', a.currency, 'bank_name', a.bank_name, 'account_number', a.account_number, 'account_name', a.account_name)), '[]') from virtual_accounts a where a.user_id = v_uid and a.status = 'active'),
    'withdraw', capability_check(v_uid, 'withdraw'));
end $$;
grant execute on function wallet_summary() to authenticated;

-- Finance reconciliation: deposits the provider confirmed against what the ledger shows. Differences are listed, never auto-corrected.
create or replace function deposit_reconciliation(p_from timestamptz, p_to timestamptz) returns table (provider text, provider_ref text, user_id uuid, amount_minor bigint, currency text, deposit_status text, ledger_minor bigint, difference text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['finance_operator']);
  return query select d.provider, d.provider_ref, d.user_id, d.amount_minor, d.currency, d.status,
      coalesce((select sum(l.amount_minor) from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c'), 0)::bigint,
      case when d.status = 'credited' and not exists (select 1 from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c') then 'credited_without_ledger_entry'
           when d.status <> 'credited' and exists (select 1 from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c') then 'ledger_entry_without_credit'
           when d.status = 'credited' and (select sum(l.amount_minor) from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c') <> d.amount_minor then 'amount_mismatch'
           else null end
    from wallet_deposits d where d.created_at >= p_from and d.created_at < p_to
      and (d.status in ('credited','held') ) order by d.created_at;
end $$;
grant execute on function deposit_reconciliation(timestamptz, timestamptz) to authenticated;
