-- Withdrawal levels (Starter / Standard / Enhanced). The rules live in src/shared/withdrawalTiers.ts; this function only gathers the facts they need.
-- A "trade" counts only if it is a settled order or a settled or closed sourcing request, with a different person, worth at least the minimum value
-- (default 2,000 in minor units: 200000), counted once per other person. Idempotent. NOT run against a live database: apply on a Supabase branch first.

create or replace function withdrawal_tier_facts(p_user uuid, p_min_trade_minor bigint default 200000)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'account_age_days', coalesce((select extract(epoch from (now() - p.created_at)) / 86400.0 from profiles p where p.id = p_user), 0),
    'distinct_trades', (
      select count(distinct t.cp) from (
        select case when o.buyer_id = p_user then o.seller_id else o.buyer_id end as cp
          from orders o
          where o.status = 'SETTLED' and p_user in (o.buyer_id, o.seller_id, o.agent_id) and round(o.total * 100) >= p_min_trade_minor
        union all
        select case when r.client_id = p_user then r.sourcer_id else r.client_id end
          from sourcing_requests r
          where r.status in ('SETTLED', 'CLOSED') and p_user in (r.client_id, r.sourcer_id) and r.escrow_minor >= p_min_trade_minor
      ) t where t.cp is not null and t.cp <> p_user),
    'enhanced_verified', coalesce((verification_summary(p_user) ->> 'business_verified')::boolean, false) or coalesce((verification_summary(p_user) ->> 'aml_screened')::boolean, false)
  )
$$;
revoke all on function withdrawal_tier_facts(uuid, bigint) from public, anon, authenticated;
grant execute on function withdrawal_tier_facts(uuid, bigint) to service_role;

-- The person's own view (for the wallet screen). Their own facts only.
create or replace function my_withdrawal_tier_facts() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  return withdrawal_tier_facts(auth.uid());
end $$;
revoke all on function my_withdrawal_tier_facts() from public, anon;
grant execute on function my_withdrawal_tier_facts() to authenticated;

-- Checks (branch):
--   1. select withdrawal_tier_facts('<a user id>');  -> {"account_age_days": ..., "distinct_trades": n, "enhanced_verified": bool}. A user with two settled orders (>= 2,000 each) with two different people shows 2.
--   2. Two settled orders with the SAME other person count once.
--   3. As an ordinary signed-in user: select withdrawal_tier_facts('<another id>'); -> permission denied. select my_withdrawal_tier_facts(); -> your own.
-- Rollback: drop function my_withdrawal_tier_facts(); drop function withdrawal_tier_facts(uuid, bigint);
