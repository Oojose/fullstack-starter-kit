create table if not exists public.reconciliation_runs (
 id uuid primary key default gen_random_uuid(), run_at timestamptz not null default now(),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 severity text not null check(severity in ('ok','warning','critical')),
 held_minor bigint not null, provider_minor bigint, drift_minor bigint,
 snapshot jsonb not null, findings jsonb not null default '[]'
);
create index if not exists reconciliation_runs_currency_idx on public.reconciliation_runs(currency,run_at desc);
drop trigger if exists reconciliation_runs_append_only on public.reconciliation_runs;
create trigger reconciliation_runs_append_only before update or delete on public.reconciliation_runs for each row execute function public.block_ledger_mutation();
alter table public.reconciliation_runs enable row level security;
revoke all on public.reconciliation_runs from anon,authenticated;

create or replace function public.ledger_integrity_snapshot()
returns table(ccy text,unbalanced_transactions bigint,negative_accounts bigint,settled_escrow_accounts bigint,settled_escrow_minor bigint,held_minor bigint)
language sql stable security definer set search_path=public,pg_temp as $$
 with posted as(select transaction_ref,account,currency,direction,amount_minor from public.financial_ledger where status='posted'),
 unbalanced as(select t.currency,count(*) n from(select transaction_ref,currency from posted group by transaction_ref,currency
  having sum(case direction when 'debit' then amount_minor else 0 end)<>sum(case direction when 'credit' then amount_minor else 0 end)) t group by t.currency),
 balances as(select account,currency,sum(case direction when 'credit' then amount_minor else -amount_minor end) bal from posted group by account,currency),
 negatives as(select currency,count(*) n from balances where (account like 'user\_%' escape '\' or account like 'escrow:%') and bal<0 group by currency),
 escrow_left as(select b.currency,count(*) n,sum(b.bal) minor from balances b where b.account like 'escrow:%' and b.bal<>0 and (
  exists(select 1 from public.orders o where o.id::text=substr(b.account,8) and o.status in('SETTLED','REFUNDED','CLOSED','CANCELLED','REJECTED'))
  or exists(select 1 from public.sourcing_requests r where r.id::text=substr(b.account,8) and r.status in('SETTLED','CLOSED','REFUNDED','CANCELLED','REJECTED','EXPIRED'))
 ) group by b.currency),
 held as(select currency,sum(bal) minor from balances where account not like 'external\_%' escape '\' group by currency)
 select h.currency,coalesce(u.n,0),coalesce(n.n,0),coalesce(e.n,0),coalesce(e.minor,0)::bigint,h.minor::bigint
 from held h left join unbalanced u on u.currency=h.currency left join negatives n on n.currency=h.currency left join escrow_left e on e.currency=h.currency order by h.currency
$$;
revoke all on function public.ledger_integrity_snapshot() from public,anon,authenticated;
grant execute on function public.ledger_integrity_snapshot() to service_role;

create or replace function public.admin_reconciliation_runs(p_limit int default 30)
returns setof public.reconciliation_runs language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not(public.caller_is_platform_admin() or public.staff_has_any_role(array['finance_operator'])) then
  raise exception 'Only platform admins and finance staff can see the money check.' using errcode='insufficient_privilege';
 end if;
 return query select * from public.reconciliation_runs order by run_at desc,currency limit least(greatest(coalesce(p_limit,30),1),200);
end $$;
revoke all on function public.admin_reconciliation_runs(int) from public,anon;
grant execute on function public.admin_reconciliation_runs(int) to authenticated;
alter table public.security_events drop constraint if exists security_events_type_check;
alter table public.security_events add constraint security_events_type_check check(type in('webhook_signature_failed','large_withdrawal','payout_volume_spike','repeated_failed_sign_ins','ledger_mismatch','ledger_attention'));