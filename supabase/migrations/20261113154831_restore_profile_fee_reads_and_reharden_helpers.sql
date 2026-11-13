-- Complete the username profile read path and expose the existing fee configuration without changing pricing.
grant select (username) on public.profiles to authenticated;

create or replace function public.my_service_charge() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_pct numeric;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;
  select commission_pct into v_pct from platform_commission_configs where is_active limit 1;
  return jsonb_build_object('commissionPct', coalesce(v_pct, 5.00), 'firstDealFree', false);
end $$;
revoke all on function public.my_service_charge() from public, anon;
grant execute on function public.my_service_charge() to authenticated, service_role;

alter function public.profiles_guard() set search_path = public, pg_temp;
alter function public.profiles_hold_role() set search_path = public, pg_temp;
alter function public._km(double precision, double precision, double precision, double precision) set search_path = public, pg_temp;
alter function public._category_covers(text[], text[], text, text) set search_path = public, pg_temp;
alter function public._default_channels(text) set search_path = public, pg_temp;
alter function public._username_ok(text) set search_path = public, pg_temp;

revoke all on function public.profiles_guard() from public, anon, authenticated;
revoke all on function public.profiles_hold_role() from public, anon, authenticated;
revoke all on function public._km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public._category_covers(text[], text[], text, text) from public, anon, authenticated;
revoke all on function public._default_channels(text) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
