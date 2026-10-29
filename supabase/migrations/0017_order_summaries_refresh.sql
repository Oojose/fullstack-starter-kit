-- 0017: `create view ... select o.*` freezes its column list at creation time, so columns added to
-- `orders` in later migrations (0011+) never reached order_summaries. Rebuild it after 0018's
-- columns exist (this file is ordered before 0018, so 0018 rebuilds again at its end).
drop view if exists order_summaries;
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o
  join profiles b on b.id = o.buyer_id
  join profiles s on s.id = o.seller_id;
