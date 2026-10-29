-- Deny-by-default: RLS enabled on every table exposed through the Data API, then explicit
-- allow policies per §11. No policy = no access. Helper functions reduce duplicated joins
-- while keeping each policy's intent readable.

create function is_seller_of_order(o orders) returns boolean language sql stable as $$
  select o.seller_id = auth.uid();
$$;
create function is_buyer_of_order(o orders) returns boolean language sql stable as $$
  select o.buyer_id = auth.uid();
$$;
create function is_agent_of_order(o orders) returns boolean language sql stable as $$
  select o.agent_id = auth.uid();
$$;

alter table profiles enable row level security;
alter table buyer_profiles enable row level security;
alter table seller_profiles enable row level security;
alter table agent_profiles enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table order_events enable row level security;
alter table payments enable row level security;
alter table deals enable row level security;
alter table deal_events enable row level security;
alter table conversations enable row level security;
alter table conversation_participants enable row level security;
alter table messages enable row level security;
alter table channel_connections enable row level security;
alter table notification_preferences enable row level security;
alter table notifications enable row level security;
alter table notification_deliveries enable row level security;
alter table audit_log enable row level security;
alter table webhook_events enable row level security;

-- ---------------------------------------------------------------- profiles
create policy profiles_select_own on profiles for select using (id = auth.uid());
create policy profiles_update_own on profiles for update using (id = auth.uid());
-- A buyer/seller/agent needs to see the *counterparty's* name on a shared order/deal — narrow,
-- read-only exposure rather than opening profiles globally.
create policy profiles_select_counterparty on profiles for select using (
  exists (select 1 from orders o where (o.buyer_id = profiles.id or o.seller_id = profiles.id)
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or o.agent_id = auth.uid()))
  or exists (select 1 from deals d where (d.buyer_id = profiles.id or d.seller_id = profiles.id or d.agent_id = profiles.id)
    and (d.buyer_id = auth.uid() or d.seller_id = auth.uid() or d.agent_id = auth.uid()))
);

create policy buyer_profiles_owner on buyer_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy agent_profiles_owner on agent_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Seller profiles are the storefront: any authenticated user can read a verified/pending one
-- (buyers need to browse sellers), only the owner can write.
create policy seller_profiles_select_all on seller_profiles for select using (auth.role() = 'authenticated');
create policy seller_profiles_update_own on seller_profiles for update using (user_id = auth.uid());
create policy seller_profiles_insert_own on seller_profiles for insert with check (user_id = auth.uid());

-- ---------------------------------------------------------------- orders
create policy orders_select_participant on orders for select using (
  buyer_id = auth.uid() or seller_id = auth.uid() or agent_id = auth.uid()
);
-- No direct insert/update policy: all writes go through Edge Functions using the service role,
-- which re-validates state server-side (§7, §11). The frontend can SELECT, never mutate directly.

create policy order_items_select on order_items for select using (
  exists (select 1 from orders o where o.id = order_items.order_id
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or o.agent_id = auth.uid()))
);
create policy order_events_select on order_events for select using (
  exists (select 1 from orders o where o.id = order_events.order_id
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or o.agent_id = auth.uid()))
);

-- ---------------------------------------------------------------- payments
create policy payments_select_participant on payments for select using (
  payer_id = auth.uid() or payee_id = auth.uid()
  or exists (select 1 from orders o where o.id = payments.order_id
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or o.agent_id = auth.uid()))
);

-- ---------------------------------------------------------------- deals
create policy deals_select_participant on deals for select using (
  agent_id = auth.uid() or buyer_id = auth.uid() or seller_id = auth.uid()
);
create policy deal_events_select on deal_events for select using (
  exists (select 1 from deals d where d.id = deal_events.deal_id
    and (d.agent_id = auth.uid() or d.buyer_id = auth.uid() or d.seller_id = auth.uid()))
);

-- ---------------------------------------------------------------- communication
-- Messages/conversations are protected through conversation membership, per §11's explicit rule.
create policy conversations_select_member on conversations for select using (
  exists (select 1 from conversation_participants cp where cp.conversation_id = conversations.id and cp.user_id = auth.uid())
);
create policy conv_participants_select_own on conversation_participants for select using (
  user_id = auth.uid()
  or exists (select 1 from conversation_participants me where me.conversation_id = conversation_participants.conversation_id and me.user_id = auth.uid())
);
create policy messages_select_member on messages for select using (
  exists (select 1 from conversation_participants cp where cp.conversation_id = messages.conversation_id and cp.user_id = auth.uid())
);
-- In-app messages a participant sends themselves can be inserted directly; system/channel
-- messages (whatsapp/telegram/system) are only ever written by Edge Functions (service role).
create policy messages_insert_own_in_app on messages for insert with check (
  sender_user_id = auth.uid() and channel = 'in_app' and direction = 'outbound'
  and exists (select 1 from conversation_participants cp where cp.conversation_id = messages.conversation_id and cp.user_id = auth.uid())
);

-- ---------------------------------------------------------------- channels & notifications
create policy channel_connections_owner on channel_connections for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notification_prefs_owner on notification_preferences for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_select_own on notifications for select using (user_id = auth.uid());
create policy notifications_update_own on notifications for update using (user_id = auth.uid());
create policy notification_deliveries_select on notification_deliveries for select using (
  exists (select 1 from notifications n where n.id = notification_deliveries.notification_id and n.user_id = auth.uid())
);

-- ---------------------------------------------------------------- audit / webhooks
-- No SELECT policy for regular users on audit_log or webhook_events: service-role only,
-- exactly per §14/§30 (compliance data, not user-facing).
