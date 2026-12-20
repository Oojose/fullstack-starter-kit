-- Restrict internal SECURITY DEFINER helpers to their intended call paths.
-- Country payment methods remain available to authenticated clients; anon callers
-- must not use the SECURITY DEFINER wrapper to bypass table-level grants.
revoke execute on function public._first_deal_waiver_available(uuid) from public, anon, authenticated;
revoke execute on function public.orders_apply_first_deal_waiver() from public, anon, authenticated;
revoke execute on function public.country_payment_methods_available(text) from public, anon;
grant execute on function public.country_payment_methods_available(text) to authenticated, service_role;

-- Pin all remaining mutable helper paths. pg_temp is explicitly last so a
-- caller-created temporary object cannot shadow an application object.
alter function public._clean_offerings(jsonb) set search_path = pg_catalog, public, pg_temp;
alter function public._default_channels(text) set search_path = pg_catalog, public, pg_temp;
alter function public._norm_phone(text) set search_path = pg_catalog, public, pg_temp;
alter function public._username_ok(text) set search_path = pg_catalog, public, pg_temp;
alter function public.profiles_guard() set search_path = pg_catalog, public, pg_temp;

-- The two first-deal SECURITY DEFINER routines already have pinned paths; place
-- pg_temp last and pg_catalog first for a consistent hardened execution context.
alter function public._first_deal_waiver_available(uuid) set search_path = pg_catalog, public, pg_temp;
alter function public.orders_apply_first_deal_waiver() set search_path = pg_catalog, public, pg_temp;
alter function public.country_payment_methods_available(text) set search_path = pg_catalog, public, pg_temp;
