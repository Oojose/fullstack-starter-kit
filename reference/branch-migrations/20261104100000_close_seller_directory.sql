-- Closes the "anyone signed in can read every seller" gap, and the area-wide seller list in the broadcast popup.
--
-- BEFORE: policy seller_profiles_select_all let any signed-in user SELECT every seller row (business name, trust, categories, city), so the whole directory could be scraped.
-- AFTER:
--   * A seller row is readable by: its owner, platform admins, and people actually in a deal with that seller (the buyer, transporter or deal agent on one of their orders,
--     or a transporter who has been offered one of their deliveries). Nobody else can read the table at all.
--   * Someone who has just FOUND a seller by exact username/phone (and has no order yet) reads the storefront card through seller_card(id): one seller, by id, rate-limited.
--   * The popup that used to list every seller in the area now lists only people YOU have traded with (my_trading_partners); anyone else is added by exact username or phone.
--     "Send to everyone nearby" still works: the server picks the recipients, and the buyer never sees the list.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

drop policy if exists seller_profiles_select_all on seller_profiles;
drop policy if exists seller_profiles_select_related on seller_profiles;
create policy seller_profiles_select_related on seller_profiles for select to authenticated using (
  user_id = (select auth.uid())
  or caller_is_platform_admin()
  or exists (select 1 from orders o where o.seller_id = seller_profiles.user_id and (select auth.uid()) in (o.buyer_id, o.agent_id, o.deal_agent_id))
  or exists (select 1 from delivery_matches dm join orders o on o.id = dm.order_id where o.seller_id = seller_profiles.user_id and dm.agent_id = (select auth.uid()))
);

-- One seller's storefront card, by id (the id comes from find_party). Nothing here is a list, and the pickup coordinates are never included.
create or replace function public.seller_card(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_wait int; r jsonb;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;
  v_wait := rate_limit_hit(v_uid, 'seller_card', 60, 60);
  if v_wait > 0 then raise exception 'You are searching too fast. Try again in % seconds.', v_wait; end if;
  select jsonb_build_object(
    'user_id', s.user_id, 'business_name', s.business_name, 'categories', s.categories, 'country', s.country, 'lead_time_days', s.lead_time_days,
    'verification_status', s.verification_status, 'on_time_rate', s.on_time_rate, 'trust_score', s.trust_score, 'description', s.description,
    'offerings', s.offerings, 'pickup_city', s.pickup_city, 'display_name', p.display_name, 'profile_country', p.country)
  into r from seller_profiles s join profiles p on p.id = s.user_id where s.user_id = p_id;
  return r;
end $$;
revoke all on function public.seller_card(uuid) from public, anon;
grant execute on function public.seller_card(uuid) to authenticated, service_role;

-- The popup: sellers the signed-in buyer has completed an order with, most trades first. Nobody else is listed.
drop function if exists broadcast_candidates(text, text, text, text, numeric, double precision, double precision);
create or replace function public.my_trading_partners()
returns table (user_id uuid, name text, city text, trust_score numeric, on_time_rate numeric, verified boolean, orders_together int)
language sql stable security definer set search_path = public as $$
  select s.user_id, s.business_name, s.pickup_city, s.trust_score, s.on_time_rate, s.verification_status = 'verified', count(*)::int
  from orders o join seller_profiles s on s.user_id = o.seller_id
  where o.buyer_id = auth.uid() and o.status in ('SETTLED', 'CLOSED') and s.user_id <> auth.uid()
  group by s.user_id, s.business_name, s.pickup_city, s.trust_score, s.on_time_rate, s.verification_status
  order by count(*) desc, s.business_name
  limit 40;
$$;
revoke all on function public.my_trading_partners() from public, anon;
grant execute on function public.my_trading_partners() to authenticated, service_role;

-- Checks (branch):
--   1. As a buyer with no orders: select count(*) from seller_profiles -> 0. After an order with seller S: only S is visible. As S: only your own row. As an admin: all rows.
--   2. As a transporter with a delivery offer: select * from delivery_offer_details -> still returns your offers (the view joins seller_profiles).
--   3. select seller_card('<seller uuid>') -> the card without coordinates; 61 calls in a minute -> refused.
--   4. select * from my_trading_partners() -> only sellers you have settled an order with.
--   5. Seller Home, storefront, create-order, accept-deal and the order pages still load for each role.
-- Rollback: drop policy seller_profiles_select_related on seller_profiles; create policy seller_profiles_select_all on seller_profiles for select using (auth.role() = 'authenticated');
--           drop function seller_card(uuid), my_trading_partners(); restore broadcast_candidates from 20261030110000.
