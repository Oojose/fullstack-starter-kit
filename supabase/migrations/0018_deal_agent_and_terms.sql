-- 0018: separate the deal BROKER from the DELIVERY agent, and record when terms were accepted.
-- (accept-deal writes both columns.) The fuller inspection-period / atomic-settlement contract
-- work from the original plan is NOT in this migration — see REBUILD_STATUS.md.
alter table orders
  add column if not exists deal_agent_id uuid references profiles(id),
  add column if not exists terms_accepted_at timestamptz;

create index if not exists orders_deal_agent_idx on orders(deal_agent_id);

-- Rebuild so the new columns are exposed.
drop view if exists order_summaries;
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o
  join profiles b on b.id = o.buyer_id
  join profiles s on s.id = o.seller_id;
