-- Bug fix (Phase 5 self-review, same pattern as Phase 3's — caught before it shipped this time):
-- delivery_matches -> orders -> seller_profiles is NOT embeddable in one PostgREST nested
-- select; seller_profiles and orders are sibling foreign keys to profiles, not a direct FK
-- chain. A dedicated view is the correct fix (also matches the "proper enterprise views, not
-- fragile nested embeds" standard from docs/STANDARDS.md).
create view delivery_offer_details with (security_invoker = true) as
  select
    dm.order_id, dm.agent_id, dm.status as offer_status, dm.offered_at,
    o.item_summary, o.delivery_city, o.distance_km, o.estimated_minutes, o.delivery_fee,
    sp.pickup_city
  from delivery_matches dm
  join orders o on o.id = dm.order_id
  join seller_profiles sp on sp.user_id = o.seller_id;
