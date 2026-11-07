-- The Orders list now pages newest-first by (created_at, id) for the signed-in person. These indexes let the database answer each page without sorting the whole table.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first. On a large table create them with CONCURRENTLY outside a transaction.
create index if not exists orders_buyer_created_idx on orders (buyer_id, created_at desc, id desc);
create index if not exists orders_seller_created_idx on orders (seller_id, created_at desc, id desc);
create index if not exists orders_agent_created_idx on orders (agent_id, created_at desc, id desc) where agent_id is not null;

-- Check (branch): explain select * from order_summaries where buyer_id = '<id>' order by created_at desc, id desc limit 51;  -> uses orders_buyer_created_idx, no Sort node.
-- Rollback: drop index orders_buyer_created_idx, orders_seller_created_idx, orders_agent_created_idx;
