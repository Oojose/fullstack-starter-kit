create or replace function public.my_service_charge() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_pct numeric;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;
  select commission_pct into v_pct
  from public.platform_commission_configs
  where is_active
  limit 1;
  return jsonb_build_object('commissionPct', coalesce(v_pct, 3.55), 'firstDealFree', false);
end $$;
revoke all on function public.my_service_charge() from public, anon;
grant execute on function public.my_service_charge() to authenticated, service_role;
