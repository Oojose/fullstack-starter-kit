-- Remove only duplicate indexes introduced by the first P2 draft; existing covering indexes remain.
drop index if exists public.idx_financial_ledger_order_id_fk;
drop index if exists public.idx_payments_payer_id_fk;
drop index if exists public.idx_payments_order_id_fk;
drop index if exists public.idx_orders_agent_id_fk;
drop index if exists public.idx_orders_buyer_id_fk;
drop index if exists public.idx_orders_deal_agent_id_fk;
drop index if exists public.idx_orders_seller_id_fk;
