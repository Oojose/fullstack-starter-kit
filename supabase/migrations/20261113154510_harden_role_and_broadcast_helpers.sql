-- Internal role/broadcast trigger and helper functions are not public RPC endpoints.
-- Pin search_path for every helper introduced by the restored workflow.
alter function public.profiles_guard() set search_path = public, pg_temp;
alter function public.profiles_hold_role() set search_path = public, pg_temp;
alter function public._km(double precision, double precision, double precision, double precision) set search_path = public, pg_temp;
alter function public._category_covers(text[], text[], text, text) set search_path = public, pg_temp;
alter function public._default_channels(text) set search_path = public, pg_temp;

revoke all on function public.profiles_guard() from public, anon, authenticated;
revoke all on function public.profiles_hold_role() from public, anon, authenticated;
revoke all on function public._km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public._category_covers(text[], text[], text, text) from public, anon, authenticated;
revoke all on function public._default_channels(text) from public, anon, authenticated;
