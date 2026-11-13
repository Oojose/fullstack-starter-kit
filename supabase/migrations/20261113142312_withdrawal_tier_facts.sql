create or replace function public.withdrawal_tier_facts(p_user uuid,p_min_trade_minor bigint default 200000)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
  'account_age_days',coalesce((select extract(epoch from(now()-p.created_at))/86400.0 from public.profiles p where p.id=p_user),0),
  'distinct_trades',(select count(distinct t.cp) from(
   select case when o.buyer_id=p_user then o.seller_id else o.buyer_id end cp from public.orders o
   where o.status='SETTLED' and p_user in(o.buyer_id,o.seller_id,o.agent_id) and round(o.total*100)>=p_min_trade_minor
   union all
   select case when r.client_id=p_user then r.sourcer_id else r.client_id end
   from public.sourcing_requests r where r.status in('SETTLED','CLOSED') and p_user in(r.client_id,r.sourcer_id) and r.escrow_minor>=p_min_trade_minor
  ) t where t.cp is not null and t.cp<>p_user),
  'enhanced_verified',coalesce((public.verification_summary(p_user)->>'business_verified')::boolean,false) or coalesce((public.verification_summary(p_user)->>'aml_screened')::boolean,false)
 )
$$;
revoke all on function public.withdrawal_tier_facts(uuid,bigint) from public,anon,authenticated;
grant execute on function public.withdrawal_tier_facts(uuid,bigint) to service_role;
create or replace function public.my_withdrawal_tier_facts() returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in first.' using errcode='insufficient_privilege'; end if;
 return public.withdrawal_tier_facts(auth.uid());
end $$;
revoke all on function public.my_withdrawal_tier_facts() from public,anon;
grant execute on function public.my_withdrawal_tier_facts() to authenticated;