-- P2: prioritize FK indexes on financial, order, messaging and notification hot paths.
-- Existing indexes are preserved; the 77 unused indexes are intentionally untouched.
create index if not exists idx_financial_ledger_deal_id_fk on public.financial_ledger (deal_id);
create index if not exists idx_financial_ledger_order_id_fk on public.financial_ledger (order_id);
create index if not exists idx_financial_ledger_settlement_id_fk on public.financial_ledger (settlement_id);
create index if not exists idx_financial_ledger_user_id_fk on public.financial_ledger (user_id);

create index if not exists idx_payments_payee_id_fk on public.payments (payee_id);
create index if not exists idx_payments_payer_id_fk on public.payments (payer_id);
create index if not exists idx_payments_order_id_fk on public.payments (order_id);

create index if not exists idx_orders_agent_id_fk on public.orders (agent_id);
create index if not exists idx_orders_agent_payout_withdrawal_id_fk on public.orders (agent_payout_withdrawal_id);
create index if not exists idx_orders_buyer_id_fk on public.orders (buyer_id);
create index if not exists idx_orders_deal_agent_id_fk on public.orders (deal_agent_id);
create index if not exists idx_orders_selected_delivery_agent_id_fk on public.orders (selected_delivery_agent_id);
create index if not exists idx_orders_seller_id_fk on public.orders (seller_id);

create index if not exists idx_messages_conversation_id_fk on public.messages (conversation_id);
create index if not exists idx_messages_sender_user_id_fk on public.messages (sender_user_id);

create index if not exists idx_notifications_related_conversation_id_fk on public.notifications (related_conversation_id);
create index if not exists idx_notifications_related_deal_id_fk on public.notifications (related_deal_id);
create index if not exists idx_notifications_related_order_id_fk on public.notifications (related_order_id);
create index if not exists idx_notifications_user_id_fk on public.notifications (user_id);

create index if not exists idx_marketplace_provider_operations_order_id_fk on public.marketplace_provider_operations (order_id);
create index if not exists idx_marketplace_provider_operations_payment_id_fk on public.marketplace_provider_operations (payment_id);
create index if not exists idx_marketplace_refund_requests_order_id_fk on public.marketplace_refund_requests (order_id);
create index if not exists idx_marketplace_refund_requests_payment_id_fk on public.marketplace_refund_requests (payment_id);
create index if not exists idx_message_attachments_message_id_fk on public.message_attachments (message_id);
create index if not exists idx_order_broadcasts_buyer_id_fk on public.order_broadcasts (buyer_id);
create index if not exists idx_order_broadcasts_order_id_fk on public.order_broadcasts (order_id);

-- Evaluate auth.uid() once per statement rather than once per candidate row.
drop policy if exists known_transporters_select_own on public.known_transporters;
create policy known_transporters_select_own on public.known_transporters
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists auto_payout_config_read on public.auto_payout_config;
create policy auto_payout_config_read on public.auto_payout_config
  for select to authenticated using ((select auth.uid()) is not null);
