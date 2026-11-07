-- Seller pickup coordinates: closes SECURITY_AUDIT.md open item #1.
-- Before: policy seller_profiles_select_all let ANY signed-in user read every seller's exact pickup_latitude / pickup_longitude.
-- After:  signed-in users can read every seller_profiles column EXCEPT those two (column-level privilege). The seller reads their own
--         coordinates through my_pickup(). Edge Functions use the service role and SECURITY DEFINER functions (e.g. shipment_start) run as owner,
--         so dispatch, fee/distance maths and shipment origin keep working. The city (coarse) stays visible for storefronts and offers.
-- Idempotent. Apply on a branch first. NOTE: any column added to seller_profiles later must be granted explicitly (grant select (col) ... to authenticated).

do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'seller_profiles'
    and column_name not in ('pickup_latitude', 'pickup_longitude');
  revoke select on public.seller_profiles from authenticated;
  execute format('grant select (%s) on public.seller_profiles to authenticated', cols);
end $$;

-- A seller's own exact pickup point (their own data).
create or replace function public.my_pickup()
returns table (pickup_city text, pickup_latitude double precision, pickup_longitude double precision)
language sql stable security definer set search_path = public as $$
  select sp.pickup_city, sp.pickup_latitude, sp.pickup_longitude from seller_profiles sp where sp.user_id = auth.uid();
$$;
revoke all on function public.my_pickup() from public, anon;
grant execute on function public.my_pickup() to authenticated, service_role;

-- Checks (run as a signed-in user, not the service role):
--   select pickup_latitude from seller_profiles;            -- expect: permission denied for column pickup_latitude
--   select user_id, pickup_city from seller_profiles;       -- expect: rows
--   select * from my_pickup();                              -- expect: your own row only
-- Rollback: grant select on public.seller_profiles to authenticated;
