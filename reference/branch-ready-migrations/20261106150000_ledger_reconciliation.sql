-- Daily money check. The reconcile-ledger job (cron, once a day) reads ledger_integrity_snapshot(), compares what the ledger says TES holds with the payment
-- provider's balance, and writes one row per currency to reconciliation_runs. Rules live in src/shared/reconciliation.ts. Nothing here moves or corrects money.
-- Idempotent. NOT RUN against a live database: apply on a Supabase branch first.

create table if not exists reconciliation_runs (
  id uuid primary key default gen_random_uuid(),
  run_at timestamptz not null default now(),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  severity text not null check (severity in ('ok', 'warning', 'critical')),
  held_minor bigint not null,                -- what the ledger says TES holds (every account except the outside world)
  provider_minor bigint,                     -- the provider's balance; null when it could not be read
  drift_minor bigint,                        -- provider_minor - held_minor
  snapshot jsonb not null,                   -- the integrity numbers behind this row
  findings jsonb not null default '[]'
);
GRANT ALL ON public.reconciliation_runs TO service_role;

create index if not exists reconciliation_runs_currency_idx on reconciliation_runs (currency, run_at desc);
drop trigger if exists reconciliation_runs_append_only on reconciliation_runs;
create trigger reconciliation_runs_append_only before update or delete on reconciliation_runs for each row execute function block_ledger_mutation();
alter table reconciliation_runs enable row level security;       -- no policies: the job writes with the service role; staff read through admin_reconciliation_runs()
revoke all on reconciliation_runs from anon, authenticated;

-- The numbers, per currency. Reversed entries are ignored, the same as the wallet balances.
-- Escrow accounts are named escrow:<order or sourcing request id>; "finished" statuses are those after which nothing should be left in escrow.
create or replace function ledger_integrity_snapshot()
returns table (ccy text, unbalanced_transactions bigint, negative_accounts bigint, settled_escrow_accounts bigint, settled_escrow_minor bigint, held_minor bigint)
language sql stable security definer set search_path = public as $$
  with posted as (select transaction_ref, account, currency, direction, amount_minor from financial_ledger where status = 'posted'),
  unbalanced as (
    select t.currency, count(*) as n from (
      select transaction_ref, currency from posted group by transaction_ref, currency
      having sum(case direction when 'debit' then amount_minor else 0 end) <> sum(case direction when 'credit' then amount_minor else 0 end)
    ) t group by t.currency),
  balances as (select account, currency, sum(case direction when 'credit' then amount_minor else -amount_minor end) as bal from posted group by account, currency),
  negatives as (
    select currency, count(*) as n from balances
    where (account like 'user\_%' escape '\' or account like 'escrow:%') and bal < 0 group by currency),
  escrow_left as (
    select b.currency, count(*) as n, sum(b.bal) as minor from balances b
    where b.account like 'escrow:%' and b.bal <> 0 and (
      exists (select 1 from orders o where o.id::text = substr(b.account, 8) and o.status in ('SETTLED', 'REFUNDED', 'CLOSED', 'CANCELLED', 'REJECTED'))
      or exists (select 1 from sourcing_requests r where r.id::text = substr(b.account, 8) and r.status in ('SETTLED', 'CLOSED', 'REFUNDED', 'CANCELLED', 'REJECTED', 'EXPIRED')))
    group by b.currency),
  held as (select currency, sum(bal) as minor from balances where account not like 'external\_%' escape '\' group by currency)
  select h.currency, coalesce(u.n, 0), coalesce(n.n, 0), coalesce(e.n, 0), coalesce(e.minor, 0)::bigint, h.minor::bigint
  from held h
  left join unbalanced u on u.currency = h.currency
  left join negatives n on n.currency = h.currency
  left join escrow_left e on e.currency = h.currency
  order by h.currency
$$;
revoke all on function ledger_integrity_snapshot() from public, anon, authenticated;
grant execute on function ledger_integrity_snapshot() to service_role;

-- For the back office: the recent runs, newest first. Platform admins and finance staff, on a session that passed two-step sign-in.
create or replace function admin_reconciliation_runs(p_limit int default 30)
returns setof reconciliation_runs language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (caller_is_platform_admin() or staff_has_any_role(array['finance_operator'])) then
    raise exception 'Only platform admins and finance staff can see the money check.' using errcode = 'insufficient_privilege';
  end if;
  return query select * from reconciliation_runs order by run_at desc, currency limit least(greatest(coalesce(p_limit, 30), 1), 200);
end $$;
revoke all on function admin_reconciliation_runs(int) from public, anon;
grant execute on function admin_reconciliation_runs(int) to authenticated;

-- The two new alert types.
alter table security_events drop constraint if exists security_events_type_check;
alter table security_events add constraint security_events_type_check
  check (type in ('webhook_signature_failed', 'large_withdrawal', 'payout_volume_spike', 'repeated_failed_sign_ins', 'ledger_mismatch', 'ledger_attention'));

-- Checks (branch):
--   1. select * from ledger_integrity_snapshot();  -> one row per currency; unbalanced_transactions and negative_accounts are 0 on a healthy ledger.
--   2. As an ordinary user: select * from reconciliation_runs; -> permission denied. select * from admin_reconciliation_runs(); -> error.
--   3. Run the reconcile-ledger job: one reconciliation_runs row per currency; update reconciliation_runs set severity = 'ok'; -> "append-only".
--   4. On a test database only: insert one lopsided financial_ledger row and run the job again; expect a critical run and a ledger_mismatch event.
-- Rollback: drop function admin_reconciliation_runs(int); drop function ledger_integrity_snapshot(); drop table reconciliation_runs;
--   (leave the widened security_events type check: security_events is append-only and may already hold the new types.)
