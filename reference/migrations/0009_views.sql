-- Convenience read views so the frontend gets buyer/seller display names without a client-side
-- join. RLS on the underlying `orders` table still applies to views by default in Postgres 15+
-- (security_invoker), so this does not widen access beyond the orders_select_participant policy.
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o
  join profiles b on b.id = o.buyer_id
  join profiles s on s.id = o.seller_id;

create view deal_summaries with (security_invoker = true) as
  select d.*, b.display_name as buyer_name, s.display_name as seller_name
  from deals d
  join profiles b on b.id = d.buyer_id
  join profiles s on s.id = d.seller_id;
