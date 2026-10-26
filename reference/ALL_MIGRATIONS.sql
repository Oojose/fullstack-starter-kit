-- ==== 0001_core_schema.sql
-- TES 2.0 Phase 2 — core schema. Individual accounts, three roles, no tenants/orgs.
create extension if not exists "pgcrypto";

create type user_role as enum ('buyer', 'seller', 'agent');
create type verification_status as enum ('unverified', 'pending', 'verified');

create type order_status as enum (
  'DRAFT','SUBMITTED','APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK',
  'DELIVERED_PENDING_REVIEW','DISPUTED','SETTLED','CLOSED','REJECTED','CANCELLED','REFUNDED','RESOLVED'
);
create type payment_rail as enum ('bank_transfer','card','mobile_money','escrow_ton');
create type payment_status as enum ('pending','processing','settled','failed');
create type deal_status as enum ('prospecting','negotiating','order_placed','in_progress','completed','fell_through');
create type channel_type as enum ('in_app','whatsapp','telegram','email','system');
create type message_direction as enum ('inbound','outbound','system');
create type channel_conn_status as enum ('pending','connected','disconnected','failed');
create type delivery_status as enum ('queued','sent','delivered','failed');

-- ---------------------------------------------------------------- profiles
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role user_role not null,
  display_name text not null,
  email text,
  phone text,
  country text,
  avatar_url text,
  verification_status verification_status not null default 'unverified',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table buyer_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  buyer_name text not null,
  country text,
  default_currency text not null default 'NGN',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table seller_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  business_name text not null,
  categories text[] not null default '{}',
  country text,
  lead_time_days integer not null default 5,
  verification_status verification_status not null default 'pending',
  on_time_rate numeric(5,4) not null default 0,
  trust_score numeric(5,2) not null default 0,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table agent_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  display_name text not null,
  commission_default_pct numeric(5,2) not null default 2.5,
  verification_status verification_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bootstraps profile row on signup; role/display_name come from auth signup metadata.
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, role, display_name, email)
  values (
    new.id,
    coalesce((new.raw_user_meta_data->>'role')::user_role, 'buyer'),
    coalesce(new.raw_user_meta_data->>'display_name', new.email),
    new.email
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

create function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

create trigger profiles_set_updated_at before update on profiles for each row execute function set_updated_at();
create trigger buyer_profiles_set_updated_at before update on buyer_profiles for each row execute function set_updated_at();
create trigger seller_profiles_set_updated_at before update on seller_profiles for each row execute function set_updated_at();
create trigger agent_profiles_set_updated_at before update on agent_profiles for each row execute function set_updated_at();

-- ==== 0002_orders.sql
create table orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references profiles(id),
  seller_id uuid not null references profiles(id),
  agent_id uuid references profiles(id),
  status order_status not null default 'DRAFT',
  currency text not null default 'NGN',
  subtotal numeric(14,2) not null,
  fees numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  delivery_deadline date,
  risk_state text not null default 'normal' check (risk_state in ('normal','watch','at_risk')),
  item_summary text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  settled_at timestamptz,
  cancelled_at timestamptz
);
create index orders_buyer_idx on orders(buyer_id);
create index orders_seller_idx on orders(seller_id);
create index orders_agent_idx on orders(agent_id);
create index orders_status_idx on orders(status);
create trigger orders_set_updated_at before update on orders for each row execute function set_updated_at();

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  description text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price > 0),
  currency text not null default 'NGN',
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index order_items_order_idx on order_items(order_id);

create table order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  actor_user_id uuid references profiles(id),
  event_type text not null,
  from_status order_status,
  to_status order_status,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index order_events_order_idx on order_events(order_id);

-- ==== 0003_payments.sql
create table payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  payer_id uuid not null references profiles(id),
  payee_id uuid references profiles(id),
  rail payment_rail not null,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'NGN',
  status payment_status not null default 'pending',
  provider text,
  provider_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz
);
create index payments_order_idx on payments(order_id);
create index payments_payer_idx on payments(payer_id);
create trigger payments_set_updated_at before update on payments for each row execute function set_updated_at();

-- ==== 0004_deals.sql
create table deals (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references profiles(id),
  buyer_id uuid not null references profiles(id),
  seller_id uuid not null references profiles(id),
  order_id uuid references orders(id),
  status deal_status not null default 'prospecting',
  estimated_value numeric(14,2) not null,
  currency text not null default 'NGN',
  commission_pct numeric(5,2) not null,
  commission_amount numeric(14,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index deals_agent_idx on deals(agent_id);
create index deals_buyer_idx on deals(buyer_id);
create index deals_seller_idx on deals(seller_id);
create trigger deals_set_updated_at before update on deals for each row execute function set_updated_at();

create table deal_events (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  actor_user_id uuid references profiles(id),
  event_type text not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index deal_events_deal_idx on deal_events(deal_id);

-- ==== 0005_communication.sql
-- One TES conversation per context; channel is metadata on the message, never a separate source of truth.
create table conversations (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid references profiles(id),
  seller_id uuid references profiles(id),
  agent_id uuid references profiles(id),
  order_id uuid references orders(id),
  deal_id uuid references deals(id),
  subject text,
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz
);
create index conversations_order_idx on conversations(order_id);
create index conversations_deal_idx on conversations(deal_id);
create trigger conversations_set_updated_at before update on conversations for each row execute function set_updated_at();

create table conversation_participants (
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  participant_role user_role not null,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (conversation_id, user_id)
);
create index conv_participants_user_idx on conversation_participants(user_id);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender_user_id uuid references profiles(id),
  direction message_direction not null,
  channel channel_type not null default 'in_app',
  body text not null,
  message_type text not null default 'text',
  provider_message_id text,
  provider_thread_id text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz
);
create index messages_conversation_idx on messages(conversation_id, created_at);
create unique index messages_provider_dedupe_idx on messages(channel, provider_message_id) where provider_message_id is not null;

-- Keep conversations.last_message_at current for cheap "recent conversations" sorting.
create function touch_conversation() returns trigger language plpgsql as $$
begin
  update conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;
create trigger messages_touch_conversation after insert on messages for each row execute function touch_conversation();

-- ==== 0006_channels_notifications.sql
create table channel_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  channel channel_type not null check (channel in ('whatsapp','telegram')),
  external_account_id text,
  external_chat_id text,
  phone_number text,
  username text,
  status channel_conn_status not null default 'pending',
  connected_at timestamptz,
  disconnected_at timestamptz,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, channel)
);
create trigger channel_connections_set_updated_at before update on channel_connections for each row execute function set_updated_at();

-- One row per (user, event_type). Absence of a row = defaults applied in the repository layer.
create table notification_preferences (
  user_id uuid not null references profiles(id) on delete cascade,
  event_type text not null,
  in_app boolean not null default true,
  whatsapp boolean not null default false,
  telegram boolean not null default false,
  email boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, event_type)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  event_type text not null,
  title text not null,
  body text not null,
  related_order_id uuid references orders(id),
  related_deal_id uuid references deals(id),
  related_conversation_id uuid references conversations(id),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications(user_id, created_at desc);

create table notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references notifications(id) on delete cascade,
  channel channel_type not null,
  status delivery_status not null default 'queued',
  provider_message_id text,
  attempt_count integer not null default 0,
  last_error text,
  sent_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger notification_deliveries_set_updated_at before update on notification_deliveries for each row execute function set_updated_at();

-- ==== 0007_audit_webhooks.sql
create table audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_state jsonb,
  after_state jsonb,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on audit_log(entity_type, entity_id);

-- Idempotency for inbound provider webhooks. provider_event_id is unique per provider.
create table webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('whatsapp','telegram')),
  provider_event_id text not null,
  event_type text not null,
  payload jsonb not null,
  processing_status text not null default 'pending' check (processing_status in ('pending','processed','failed','duplicate')),
  processed_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

-- ==== 0008_rls.sql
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

-- ==== 0009_views.sql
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

-- ==== 0010_agent_activity_and_calls.sql
-- Agent movement/status trail, so a seller can monitor an agent's progress on an order the way
-- DoorDash/delivery apps show a courier's status trail — a sequence of discrete checkpoints,
-- not continuous GPS (no location-streaming infra in this pass; lat/lng columns are optional
-- and nullable for when/if that's added later).
create type checkin_status as enum (
  'assigned','heading_to_seller','at_seller','picked_up','heading_to_buyer','at_buyer','delivered','issue'
);

create table agent_checkins (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  deal_id uuid references deals(id),
  agent_id uuid not null references profiles(id),
  status checkin_status not null,
  note text,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);
create index agent_checkins_order_idx on agent_checkins(order_id, created_at);
create index agent_checkins_agent_idx on agent_checkins(agent_id);

-- Call log. NOT an automatic capture of WhatsApp/Telegram voice calls — neither provider
-- exposes call events to third-party apps. This records calls participants report themselves
-- (manual, right after the call) or, in future, calls placed through TES's own masked-calling
-- telephony provider (see channel check constraint: 'tes_voice' is reserved for that, unused
-- until such a provider is actually integrated).
create type call_outcome as enum ('completed','missed','no_answer','failed');

create table calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references conversations(id),
  order_id uuid references orders(id),
  deal_id uuid references deals(id),
  initiated_by uuid not null references profiles(id),
  counterparty_id uuid not null references profiles(id),
  channel text not null check (channel in ('whatsapp','telegram','tes_voice')),
  outcome call_outcome not null,
  duration_seconds integer check (duration_seconds >= 0),
  logged_by uuid not null references profiles(id), -- who filled in this record; may differ from initiated_by
  note text,
  created_at timestamptz not null default now(),
  constraint calls_order_or_deal check (order_id is not null or deal_id is not null)
);
create index calls_order_idx on calls(order_id, created_at);
create index calls_conversation_idx on calls(conversation_id, created_at);

alter table agent_checkins enable row level security;
alter table calls enable row level security;

-- The whole point: buyer, seller AND agent on the same order can all see the checkin trail —
-- this is what "seller can monitor agent movement" means at the RLS level.
create policy agent_checkins_select_participant on agent_checkins for select using (
  exists (select 1 from orders o where o.id = agent_checkins.order_id
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or o.agent_id = auth.uid()))
);
-- Only the assigned agent can post a checkin for their own order.
create policy agent_checkins_insert_self on agent_checkins for insert with check (
  agent_id = auth.uid()
  and exists (select 1 from orders o where o.id = agent_checkins.order_id and o.agent_id = auth.uid())
);

create policy calls_select_participant on calls for select using (
  exists (select 1 from orders o where o.id = calls.order_id
    and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or o.agent_id = auth.uid()))
  or exists (select 1 from deals d where d.id = calls.deal_id
    and (d.buyer_id = auth.uid() or d.seller_id = auth.uid() or d.agent_id = auth.uid()))
  or initiated_by = auth.uid() or counterparty_id = auth.uid()
);
-- Anyone on the order OR the deal (pre-order calls) can log a call, but only as themselves
-- (logged_by = auth.uid()) — no one can fabricate a call record on someone else's behalf.
create policy calls_insert_participant on calls for insert with check (
  logged_by = auth.uid()
  and (
    exists (select 1 from orders o where o.id = calls.order_id
      and (o.buyer_id = auth.uid() or o.seller_id = auth.uid() or o.agent_id = auth.uid()))
    or exists (select 1 from deals d where d.id = calls.deal_id
      and (d.buyer_id = auth.uid() or d.seller_id = auth.uid() or d.agent_id = auth.uid()))
  )
);

-- ==== 0011_locations_delivery_fees.sql
-- Phase 5: locations, agent delivery capability, computed distance/ETA, delivery fee &
-- platform commission, and the agent-matching/offer mechanism. See docs/JOURNEYS.md for the
-- product reasoning behind every column here.

create type vehicle_type as enum ('bicycle','bike','car','van','truck');
create type fee_payer as enum ('seller_pays','buyer_pays','split','platform_absorbs');
create type match_status as enum ('offered','accepted','declined','expired');

-- ---- Seller pickup location ----
alter table seller_profiles
  add column pickup_city text,
  add column pickup_latitude double precision,
  add column pickup_longitude double precision;

-- ---- Agent delivery capability (registration-time options, per your spec) ----
alter table agent_profiles
  add column vehicle_type vehicle_type,
  add column service_city text,
  add column service_radius_km numeric(6,2) default 20,
  add column is_available boolean not null default false;
create index agent_profiles_service_city_idx on agent_profiles(service_city) where is_available;

-- ---- Deals: agent is no longer required at creation (buyer/seller can start one before any
--      agent is involved; agent gets assigned later through matching) ----
alter table deals alter column agent_id drop not null;
alter table deals add column item_summary text; -- terms being proposed, mirrors orders.item_summary

-- ---- Orders: delivery location, computed distance/ETA, fee + commission ----
alter table orders
  add column delivery_city text,
  add column delivery_latitude double precision,
  add column delivery_longitude double precision,
  add column distance_km numeric(8,2),
  add column estimated_minutes integer,       -- null once past the "precise ETA" distance threshold
  add column delivery_mode vehicle_type,
  add column fee_payer fee_payer not null default 'seller_pays',
  add column delivery_fee numeric(12,2),
  add column platform_commission_pct numeric(5,2) not null default 5.0,
  add column platform_commission_amount numeric(14,2),
  add column ready_at timestamptz;            -- seller's "ready for pickup" date/time

-- ---- Delivery matching: TES offers a job to candidate agents; first to accept gets it.
--      Auditable record of who was offered, not just who ended up assigned. ----
create table delivery_matches (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  agent_id uuid not null references profiles(id),
  status match_status not null default 'offered',
  offered_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (order_id, agent_id)
);
create index delivery_matches_order_idx on delivery_matches(order_id);
create index delivery_matches_agent_pending_idx on delivery_matches(agent_id) where status = 'offered';

alter table delivery_matches enable row level security;
create policy delivery_matches_select on delivery_matches for select using (
  agent_id = auth.uid()
  or exists (select 1 from orders o where o.id = delivery_matches.order_id and (o.buyer_id = auth.uid() or o.seller_id = auth.uid()))
);
-- No insert/update policy for the browser — only the matching Edge Function (service role)
-- creates offers, and only accept-delivery/decline-delivery (also service role) change status.

-- ==== 0012_deal_acceptance.sql
-- Explicit terms-acceptance tracking, so "buyer accepts the deal" is a real, auditable step
-- rather than implied by whoever creates the order. Any role can initiate (initiated_by);
-- whichever side didn't initiate has to accept before an order gets created from the deal.
-- Agent-initiated deals need BOTH buyer and seller to accept, since the agent is proposing on
-- behalf of two people who may not have talked yet.
alter table deals
  add column initiated_by uuid references profiles(id),
  add column initiator_role user_role,
  add column buyer_accepted_at timestamptz,
  add column seller_accepted_at timestamptz;

-- Backfill existing seed rows (all agent-initiated in seed.sql) so they read as already-agreed.
update deals set initiated_by = agent_id, initiator_role = 'agent', buyer_accepted_at = created_at, seller_accepted_at = created_at
  where initiated_by is null;

-- ==== 0013_delivery_offer_view.sql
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

-- ==== 0014_routing_provenance.sql
-- Tracks whether distance/duration came from a real routing API or the honest estimated
-- fallback, so the UI can label it correctly instead of implying false precision.
alter table orders
  add column distance_source text check (distance_source in ('routed', 'estimated')),
  add column route_duration_minutes integer;

-- ==== 0015_ranked_dispatch.sql
-- Queued = ranked and waiting their turn; offered = currently has the live offer. Storing the
-- whole ranked list (not just the current offeree) makes the dispatch decision auditable —
-- you can see who else was in line, not just who ended up with the job.
alter type match_status add value 'queued';

-- Phase: ranked dispatch. Replaces "offer to every matching agent simultaneously" with a
-- scored ranking offered sequentially — matches spec §23's explicit requirement for a
-- configurable weighted dispatch score, not acceptance-rate-alone, and not an unranked blast.

-- ---- Agent performance tracking (the raw inputs to the dispatch score) ----
alter table agent_profiles
  add column total_offered integer not null default 0,
  add column total_accepted integer not null default 0,
  add column total_declined integer not null default 0,
  add column total_expired integer not null default 0,
  add column total_completed integer not null default 0,
  add column total_failed integer not null default 0,
  add column rating numeric(3,2) not null default 5.0 check (rating between 0 and 5),
  add column last_failure_at timestamptz;

-- ---- Dispatch weights — admin-configurable, versioned (never hardcoded in application code) ----
create table dispatch_weight_configs (
  id uuid primary key default gen_random_uuid(),
  is_active boolean not null default false,
  availability_weight numeric(6,3) not null default 10,
  service_area_match_weight numeric(6,3) not null default 15,
  category_match_weight numeric(6,3) not null default 10,
  acceptance_performance_weight numeric(6,3) not null default 20,
  completion_performance_weight numeric(6,3) not null default 25,
  reliability_weight numeric(6,3) not null default 15,
  rating_weight numeric(6,3) not null default 10,
  active_workload_penalty numeric(6,3) not null default 8,
  recent_failure_penalty numeric(6,3) not null default 20,
  offer_timeout_minutes integer not null default 10,
  created_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  note text
);
-- Only one active config at a time — enforced here, not just by convention.
create unique index dispatch_weight_configs_one_active on dispatch_weight_configs (is_active) where is_active;
insert into dispatch_weight_configs (is_active, note) values (true, 'Initial default weights — tune based on real dispatch outcomes once live.');

-- ---- Sequential ranked offers ----
-- The unique(order_id, agent_id) constraint from migration 0011 still applies unchanged — an
-- agent is still offered a given order at most once per dispatch cycle.
alter table delivery_matches
  add column rank integer,
  add column score numeric(8,3),
  add column expires_at timestamptz;

-- delivery_offer_details (migration 0013) needs the new columns so the UI can show "respond by"
drop view if exists delivery_offer_details;   -- column order changes, so CREATE OR REPLACE VIEW is not allowed
create view delivery_offer_details with (security_invoker = true) as
  select
    dm.order_id, dm.agent_id, dm.status as offer_status, dm.offered_at, dm.rank, dm.score, dm.expires_at,
    o.item_summary, o.delivery_city, o.distance_km, o.estimated_minutes, o.delivery_fee,
    sp.pickup_city
  from delivery_matches dm
  join orders o on o.id = dm.order_id
  join seller_profiles sp on sp.user_id = o.seller_id;

-- NOTE: dispatch_weight_configs gets its RLS in migration 0016. (It was created here without
-- RLS — caught in review: without it any authenticated user could read AND write it.)

-- ==== 0016_fee_rules_admin.sql
-- Admin-configurable pricing (replaces the hardcoded BASE_FEE/PER_KM_RATE table that lived in
-- application code). "Admin" is NOT a new top-level role — per the product direction (no new
-- roles beyond buyer/seller/agent/sourcer), it's a capability flag on an existing account,
-- the same pattern as agent_profiles.capabilities for deal-broker vs delivery.
alter table profiles add column is_platform_admin boolean not null default false;

create table fee_rules (
  id uuid primary key default gen_random_uuid(),
  vehicle_type vehicle_type not null,
  base_fee numeric(10,2) not null check (base_fee >= 0),
  per_km_rate numeric(10,2) not null check (per_km_rate >= 0),
  cross_city_multiplier numeric(5,3) not null default 1.3 check (cross_city_multiplier >= 1),
  is_active boolean not null default false,
  effective_from timestamptz not null default now(),
  created_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  note text
);
-- Only one active rule per vehicle type at a time.
create unique index fee_rules_one_active_per_mode on fee_rules (vehicle_type) where is_active;

-- Seed the active rules from the same defaults the code previously hardcoded (delivery.ts's
-- DEFAULT_FEE_RULES) — so behavior is unchanged at migration time; admin can retune from here.
insert into fee_rules (vehicle_type, base_fee, per_km_rate, cross_city_multiplier, is_active, note) values
  ('bicycle', 300, 40, 1.3, true, 'Initial default — matches pre-migration hardcoded rate.'),
  ('bike', 500, 60, 1.3, true, 'Initial default — matches pre-migration hardcoded rate.'),
  ('car', 1000, 120, 1.3, true, 'Initial default — matches pre-migration hardcoded rate.'),
  ('van', 2500, 200, 1.3, true, 'Initial default — matches pre-migration hardcoded rate.'),
  ('truck', 5000, 350, 1.3, true, 'Initial default — matches pre-migration hardcoded rate.');

-- Platform commission — was a hardcoded `default 5.0` on orders.platform_commission_pct
-- (migration 0011). That column stays as the per-order SNAPSHOT (correct — a commission rate
-- shouldn't retroactively change for an order already in flight); this table is what order
-- creation now reads to set that snapshot, so the platform-wide rate itself is admin-tunable.
create table platform_commission_configs (
  id uuid primary key default gen_random_uuid(),
  commission_pct numeric(5,2) not null check (commission_pct >= 0 and commission_pct <= 100),
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  note text
);
create unique index platform_commission_one_active on platform_commission_configs (is_active) where is_active;
insert into platform_commission_configs (commission_pct, is_active, note) values (5.0, true, 'Initial default — matches pre-migration hardcoded column default.');

alter table fee_rules enable row level security;
alter table platform_commission_configs enable row level security;
-- Closes a gap from migration 0015, which created this table without RLS (readable AND writable
-- by any authenticated user until now).
alter table dispatch_weight_configs enable row level security;

-- Everyone authenticated can READ active rules (pricing transparency — buyers/sellers see fee
-- breakdowns that depend on these). Only platform admins can write.
create policy fee_rules_select_all on fee_rules for select using (auth.role() = 'authenticated');
create policy fee_rules_admin_write on fee_rules for all using (
  exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin)
) with check (
  exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin)
);

create policy commission_configs_select_all on platform_commission_configs for select using (auth.role() = 'authenticated');
create policy commission_configs_admin_write on platform_commission_configs for all using (
  exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin)
) with check (
  exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin)
);

create policy dispatch_weights_select_all on dispatch_weight_configs for select using (auth.role() = 'authenticated');
create policy dispatch_weights_admin_write on dispatch_weight_configs for all using (
  exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin)
) with check (
  exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin)
);

-- ==== 0017_order_summaries_refresh.sql
-- 0017: `create view ... select o.*` freezes its column list at creation time, so columns added to
-- `orders` in later migrations (0011+) never reached order_summaries. Rebuild it after 0018's
-- columns exist (this file is ordered before 0018, so 0018 rebuilds again at its end).
drop view if exists order_summaries;
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o
  join profiles b on b.id = o.buyer_id
  join profiles s on s.id = o.seller_id;

-- ==== 0018_deal_agent_and_terms.sql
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

-- ==== 0019_inspection_and_settlement.sql
-- 0019: Delivered != Settled. Inspection-period contract, immutable contract terms, append-only
-- settlements, and an atomic execute_settlement().

-- Refunds need their own payment status (cannot be used in this same transaction; execute_settlement
-- references it only as a runtime literal).
alter type payment_status add value if not exists 'refunded';

-- ---- Contract / inspection columns ------------------------------------------------------------
alter table orders
  add column if not exists inspection_hours int not null default 24 check (inspection_hours between 1 and 720),
  add column if not exists inspection_ends_at timestamptz,
  add column if not exists inspection_agreed_at timestamptz,
  add column if not exists settlement_reason text;

-- Contract terms freeze once the order is FUNDED: nobody (including a buggy function) may rewrite
-- commission, fee payer or inspection length after both sides have committed.
create or replace function orders_contract_immutable() returns trigger language plpgsql as $$
begin
  if old.status in ('FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW','DISPUTED','SETTLED','CLOSED','RESOLVED','REFUNDED') then
    if new.platform_commission_pct is distinct from old.platform_commission_pct
       or new.total is distinct from old.total
       or new.inspection_hours is distinct from old.inspection_hours
    then
      raise exception 'Contract terms are locked once an order is funded.' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_contract_lock on orders;
create trigger orders_contract_lock before update on orders for each row execute function orders_contract_immutable();

-- ---- Append-only settlement ledger -----------------------------------------------------------
create table if not exists settlements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id),      -- one settlement per order, ever
  reason text not null check (reason in ('buyer_agreed','window_expired','dispute_resolved')),
  escrow_minor bigint not null check (escrow_minor >= 0),
  currency text not null,
  created_at timestamptz not null default now()
);
create table if not exists settlement_lines (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references settlements(id),
  role text not null check (role in ('buyer','seller','agent','platform')),
  payee_id uuid references profiles(id),                    -- null for the platform
  amount_minor bigint not null,
  check (role = 'platform' or amount_minor >= 0)            -- only the platform line may be a (subsidy) negative
);
create index if not exists settlement_lines_settlement_idx on settlement_lines(settlement_id);

create or replace function block_ledger_mutation() returns trigger language plpgsql as $$
begin raise exception '% is append-only.', tg_table_name using errcode = 'restrict_violation'; end $$;
drop trigger if exists settlements_append_only on settlements;
create trigger settlements_append_only before update or delete on settlements for each row execute function block_ledger_mutation();
drop trigger if exists settlement_lines_append_only on settlement_lines;
create trigger settlement_lines_append_only before update or delete on settlement_lines for each row execute function block_ledger_mutation();

alter table settlements enable row level security;
alter table settlement_lines enable row level security;
create policy settlements_select_participant on settlements for select using (
  exists (select 1 from orders o where o.id = settlements.order_id
          and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
create policy settlement_lines_select_participant on settlement_lines for select using (
  exists (select 1 from settlements s join orders o on o.id = s.order_id
          where s.id = settlement_lines.settlement_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
-- No insert/update/delete policies: only execute_settlement() (security definer) can write.

-- ---- Atomic settlement ------------------------------------------------------------------------
-- The Edge Function computes allocation with the tested TypeScript engine; this function is the
-- last line of defence: it re-verifies conservation, locks the order row, and performs the
-- ledger insert + status flip + payment release in ONE transaction (all or nothing).
create or replace function execute_settlement(p_order_id uuid, p_reason text, p_escrow_minor bigint, p_lines jsonb, p_final_status text default 'SETTLED')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order orders%rowtype; v_sum bigint; v_id uuid;
begin
  if p_final_status not in ('SETTLED','REFUNDED') then raise exception 'Invalid final status.'; end if;
  select * into v_order from orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_order.status not in ('DELIVERED_PENDING_REVIEW','DISPUTED','RESOLVED') then
    raise exception 'Order is % — not settleable.', v_order.status using errcode = 'check_violation';
  end if;
  select coalesce(sum((l->>'amount_minor')::bigint), 0) into v_sum from jsonb_array_elements(p_lines) l;
  if v_sum <> p_escrow_minor then
    raise exception 'Settlement lines (%) do not equal escrow (%).', v_sum, p_escrow_minor using errcode = 'check_violation';
  end if;

  insert into settlements(order_id, reason, escrow_minor, currency) values (p_order_id, p_reason, p_escrow_minor, v_order.currency) returning id into v_id;
  insert into settlement_lines(settlement_id, role, payee_id, amount_minor)
    select v_id, l->>'role', nullif(l->>'payee_id','')::uuid, (l->>'amount_minor')::bigint from jsonb_array_elements(p_lines) l;

  update orders set status = p_final_status::order_status, settled_at = now(), settlement_reason = p_reason where id = p_order_id;
  update payments set status = (case when p_final_status = 'REFUNDED' then 'refunded' else 'settled' end)::payment_status, settled_at = now() where order_id = p_order_id and status in ('pending','processing');
  return v_id;
end $$;
revoke all on function execute_settlement(uuid, text, bigint, jsonb, text) from public, anon, authenticated;

-- Rebuild the view so the new columns are exposed (select o.* freezes at creation).
drop view if exists order_summaries;
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o join profiles b on b.id = o.buyer_id join profiles s on s.id = o.seller_id;

-- ==== 0020_admin_config_publish.sql
-- 0020: atomic "publish a new version" for admin-tunable config. Each call deactivates the current
-- active row and inserts the new one in ONE transaction (the unique "one active" indexes would
-- otherwise make a two-step client write fail or leave zero active rows). History is preserved:
-- old rows stay, inactive, with who/when/why. Admin-only, enforced inside the function.
create or replace function assert_platform_admin() returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_platform_admin) then
    raise exception 'Platform admin only.' using errcode = 'insufficient_privilege';
  end if;
end $$;

create or replace function admin_publish_fee_rule(p_vehicle vehicle_type, p_base numeric, p_per_km numeric, p_cross numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  update fee_rules set is_active = false where vehicle_type = p_vehicle and is_active;
  insert into fee_rules(vehicle_type, base_fee, per_km_rate, cross_city_multiplier, is_active, created_by, note)
    values (p_vehicle, p_base, p_per_km, p_cross, true, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (auth.uid(), 'FEE_RULE_PUBLISHED', 'fee_rule', v_id, jsonb_build_object('vehicle', p_vehicle, 'base', p_base, 'per_km', p_per_km, 'cross', p_cross, 'note', p_note));
  return v_id;
end $$;

create or replace function admin_publish_commission(p_pct numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  update platform_commission_configs set is_active = false where is_active;
  insert into platform_commission_configs(commission_pct, is_active, created_by, note) values (p_pct, true, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (auth.uid(), 'COMMISSION_PUBLISHED', 'commission_config', v_id, jsonb_build_object('pct', p_pct, 'note', p_note));
  return v_id;
end $$;

create or replace function admin_publish_dispatch_weights(p jsonb, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  update dispatch_weight_configs set is_active = false where is_active;
  insert into dispatch_weight_configs(is_active, availability_weight, service_area_match_weight, category_match_weight, acceptance_performance_weight,
    completion_performance_weight, reliability_weight, rating_weight, active_workload_penalty, recent_failure_penalty, offer_timeout_minutes, created_by, note)
  values (true, (p->>'availabilityWeight')::numeric, (p->>'serviceAreaMatchWeight')::numeric, (p->>'categoryMatchWeight')::numeric,
    (p->>'acceptancePerformanceWeight')::numeric, (p->>'completionPerformanceWeight')::numeric, (p->>'reliabilityWeight')::numeric,
    (p->>'ratingWeight')::numeric, (p->>'activeWorkloadPenalty')::numeric, (p->>'recentFailurePenalty')::numeric,
    (p->>'offerTimeoutMinutes')::int, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state) values (auth.uid(), 'DISPATCH_WEIGHTS_PUBLISHED', 'dispatch_config', v_id, p || jsonb_build_object('note', p_note));
  return v_id;
end $$;

revoke all on function admin_publish_fee_rule(vehicle_type, numeric, numeric, numeric, text) from public, anon;
revoke all on function admin_publish_commission(numeric, text) from public, anon;
revoke all on function admin_publish_dispatch_weights(jsonb, text) from public, anon;
grant execute on function admin_publish_fee_rule(vehicle_type, numeric, numeric, numeric, text) to authenticated;
grant execute on function admin_publish_commission(numeric, text) to authenticated;
grant execute on function admin_publish_dispatch_weights(jsonb, text) to authenticated;

-- ==== 0021_sourcer_role_enum.sql
-- 0021: Sourcer becomes a first-class role. Separate file on purpose: a new enum value cannot be
-- used in the same transaction that adds it, so nothing else lives here.
alter type user_role add value if not exists 'sourcer';

-- ==== 0022_contract_inspection_feeshare_evidence.sql
-- 0022: contract terms (mutual 24h inspection agreement), delivery-fee share, delivery agent selection,
-- delivery evidence + buyer receipt confirmation, agent capabilities. Spec §4-§8.

alter table agent_profiles add column if not exists capabilities text[] not null default '{deal_broker}'
  check (capabilities <@ array['deal_broker','delivery']::text[] and cardinality(capabilities) > 0);
update agent_profiles set capabilities = array_append(capabilities, 'delivery')
  where vehicle_type is not null and not ('delivery' = any(capabilities));

alter table orders
  add column if not exists inspection_period_enabled boolean not null default false,
  add column if not exists inspection_buyer_agreed_at timestamptz,
  add column if not exists inspection_seller_agreed_at timestamptz,
  add column if not exists receipt_confirmed_at timestamptz,
  add column if not exists receipt_method text check (receipt_method in ('otp','in_app','signature')),
  add column if not exists inspection_released_early_at timestamptz,
  add column if not exists fee_share_paid_at timestamptz,
  add column if not exists delivery_selection_mode text not null default 'tes_auto'
    check (delivery_selection_mode in ('seller_selects','buyer_seller_agree','tes_auto','tes_recommended')),
  add column if not exists selected_delivery_agent_id uuid references profiles(id),
  add column if not exists delivery_agent_agreed_by_buyer boolean not null default false,
  add column if not exists delivery_agent_agreed_by_seller boolean not null default false,
  add column if not exists delivery_requirements text,
  add column if not exists special_handling_instructions text,
  add column if not exists contract_version int not null default 1,
  add column if not exists contract_snapshot jsonb,
  add column if not exists handover_otp_hash text,
  add column if not exists handover_otp_expires_at timestamptz;

-- inspection_period_enabled can never be true unless BOTH parties agreed. Silence is not agreement.
create or replace function orders_inspection_flag() returns trigger language plpgsql as $$
begin
  new.inspection_period_enabled := (new.inspection_buyer_agreed_at is not null and new.inspection_seller_agreed_at is not null);
  return new;
end $$;
drop trigger if exists orders_inspection_flag_trg on orders;
create trigger orders_inspection_flag_trg before insert or update on orders for each row execute function orders_inspection_flag();

-- Widen the contract lock: once funded, agreement state, fee payer, fee and selected agent are frozen.
create or replace function orders_contract_immutable() returns trigger language plpgsql as $$
begin
  if old.status in ('FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW','DISPUTED','SETTLED','CLOSED','RESOLVED','REFUNDED') then
    if new.platform_commission_pct is distinct from old.platform_commission_pct
       or new.total is distinct from old.total
       or new.inspection_hours is distinct from old.inspection_hours
       or new.inspection_buyer_agreed_at is distinct from old.inspection_buyer_agreed_at
       or new.inspection_seller_agreed_at is distinct from old.inspection_seller_agreed_at
       or new.fee_payer is distinct from old.fee_payer
       or new.delivery_fee is distinct from old.delivery_fee
       or new.selected_delivery_agent_id is distinct from old.selected_delivery_agent_id
       or new.contract_snapshot is distinct from old.contract_snapshot
    then raise exception 'Contract terms are locked once an order is funded.' using errcode = 'check_violation'; end if;
  end if;
  return new;
end $$;

-- Append-only record of who agreed to what, in which contract version.
create table if not exists contract_participant_agreements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  user_id uuid not null references profiles(id),
  party text not null check (party in ('buyer','seller')),
  term text not null check (term in ('inspection_period','delivery_agent')),
  agreed boolean not null,
  contract_version int not null default 1,
  agreed_at timestamptz not null default now()
);
create index if not exists cpa_order_idx on contract_participant_agreements(order_id);
create table if not exists contract_versions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  version int not null, snapshot jsonb not null, created_by uuid references profiles(id),
  created_at timestamptz not null default now(), unique (order_id, version)
);
create trigger cpa_append_only before update or delete on contract_participant_agreements for each row execute function block_ledger_mutation();
create trigger contract_versions_append_only before update or delete on contract_versions for each row execute function block_ledger_mutation();

-- Delivery evidence: agent attestation + the buyer's own receipt confirmation (agent can never stand in for the buyer).
create table if not exists delivery_evidence (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  agent_id uuid references profiles(id),
  recorded_by uuid not null references profiles(id),
  kind text not null check (kind in ('agent_handover','seller_self_delivery')),
  delivered_at timestamptz not null default now(),
  otp_verified boolean not null default false,
  quantity_delivered numeric, condition text not null default 'unknown' check (condition in ('good','damaged','partial','unknown')),
  damaged_flag boolean not null default false, note text, photo_path text, latitude numeric, longitude numeric,
  created_at timestamptz not null default now()
);
create unique index if not exists delivery_evidence_one_per_order on delivery_evidence(order_id);
create table if not exists delivery_receipt_confirmations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id),     -- one confirmation per order: a second attempt cannot create another
  buyer_id uuid not null references profiles(id),
  method text not null check (method in ('otp','in_app','signature')),
  confirmed_at timestamptz not null default now(),
  quantity_confirmed numeric, condition text, damaged_flag boolean not null default false, note text, photo_path text, signature_path text
);
create trigger delivery_evidence_append_only before update or delete on delivery_evidence for each row execute function block_ledger_mutation();
create trigger receipts_append_only before update or delete on delivery_receipt_confirmations for each row execute function block_ledger_mutation();

alter table contract_participant_agreements enable row level security;
alter table contract_versions enable row level security;
alter table delivery_evidence enable row level security;
alter table delivery_receipt_confirmations enable row level security;
create policy cpa_participant on contract_participant_agreements for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id)));
create policy cv_participant on contract_versions for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id)));
create policy de_participant on delivery_evidence for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
create policy drc_participant on delivery_receipt_confirmations for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));

drop view if exists order_summaries;
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o join profiles b on b.id = o.buyer_id join profiles s on s.id = o.seller_id;

-- ==== 0023_ledger_wallet_withdrawals.sql
-- 0023: immutable double-entry ledger, wallet balances, reservations, payout profiles, withdrawals,
-- idempotency keys and scheduled jobs. Spec §10, §13, §19, §35, §47. Money is bigint MINOR units everywhere.

create table if not exists financial_ledger (
  id uuid primary key default gen_random_uuid(),
  transaction_ref uuid not null,
  account text not null,
  user_id uuid references profiles(id),
  order_id uuid references orders(id),
  sourcing_request_id uuid,
  deal_id uuid references deals(id),
  settlement_id uuid references settlements(id),
  entry_type text not null check (entry_type in ('buyer_funding','escrow_reservation','seller_payout','deal_agent_commission','delivery_agent_fee','sourcer_service_fee','platform_fee','refund','adjustment','withdrawal','withdrawal_fee','withdrawal_hold','withdrawal_release','wallet_topup','wallet_reservation','reservation_release')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  direction text not null check (direction in ('debit','credit')),
  status text not null default 'posted' check (status in ('posted','reversed')),
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}',
  idempotency_key text not null unique
);
create index if not exists ledger_account_idx on financial_ledger(account);
create index if not exists ledger_user_idx on financial_ledger(user_id, currency);
create index if not exists ledger_order_idx on financial_ledger(order_id);
create index if not exists ledger_txn_idx on financial_ledger(transaction_ref);
create trigger ledger_append_only before update or delete on financial_ledger for each row execute function block_ledger_mutation();
alter table financial_ledger enable row level security;
create policy ledger_owner_select on financial_ledger for select using (user_id = auth.uid());   -- no write policies: functions only

-- Post ONE transfer (a debit row + a credit row) atomically. Idempotent per key; user/escrow accounts can't go negative.
create or replace function ledger_post_transfer(
  p_from text, p_to text, p_amount bigint, p_currency text, p_type text, p_key text,
  p_order uuid default null, p_sourcing uuid default null, p_deal uuid default null, p_settlement uuid default null, p_meta jsonb default '{}'
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_ref uuid; v_bal bigint;
begin
  select transaction_ref into v_ref from financial_ledger where idempotency_key = p_key || ':d';
  if found then return v_ref; end if;
  if p_amount <= 0 then raise exception 'Transfer amount must be positive.'; end if;
  if p_from = p_to then raise exception 'A transfer needs two different accounts.'; end if;
  perform pg_advisory_xact_lock(hashtext(p_from));
  if p_from like 'user\_%' escape '\' or p_from like 'escrow:%' then
    select coalesce(sum(case direction when 'credit' then amount_minor else -amount_minor end), 0) into v_bal
      from financial_ledger where account = p_from and currency = p_currency and status = 'posted';
    if v_bal < p_amount then raise exception 'Insufficient funds in %.', split_part(p_from, ':', 1) using errcode = 'check_violation'; end if;
  end if;
  v_ref := gen_random_uuid();
  insert into financial_ledger(transaction_ref, account, user_id, order_id, sourcing_request_id, deal_id, settlement_id, entry_type, amount_minor, currency, direction, metadata, idempotency_key)
  values
   (v_ref, p_from, case when p_from like 'user\_%' escape '\' then split_part(p_from, ':', 2)::uuid end, p_order, p_sourcing, p_deal, p_settlement, p_type, p_amount, p_currency, 'debit',  p_meta, p_key || ':d'),
   (v_ref, p_to,   case when p_to   like 'user\_%' escape '\' then split_part(p_to,   ':', 2)::uuid end, p_order, p_sourcing, p_deal, p_settlement, p_type, p_amount, p_currency, 'credit', p_meta, p_key || ':c');
  return v_ref;
end $$;
revoke all on function ledger_post_transfer(text,text,bigint,text,text,text,uuid,uuid,uuid,uuid,jsonb) from public, anon, authenticated;

create or replace view wallet_balances with (security_invoker = true) as
select user_id, currency,
  coalesce(sum(case when account like 'user\_available:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as available_minor,
  coalesce(sum(case when account like 'user\_reserved:%'  escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as reserved_minor,
  coalesce(sum(case when account like 'user\_pending:%'   escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as pending_minor,
  coalesce(sum(case when account like 'user\_pending:%'   escape '\' and entry_type = 'withdrawal' and direction = 'debit' then amount_minor end), 0) as withdrawn_minor
from financial_ledger where user_id is not null and status = 'posted' group by user_id, currency;

-- Funding an order's escrow from an outside rail (called by deposit-funds and pay-delivery-fee-share).
create or replace function record_order_funding(p_order uuid, p_amount bigint, p_currency text, p_rail text, p_key text)
returns uuid language sql security definer set search_path = public as $$
  select ledger_post_transfer('external_bank', 'escrow:' || p_order::text, p_amount, p_currency, 'buyer_funding', 'fund:' || p_key, p_order, null, null, null, jsonb_build_object('rail', p_rail));
$$;
revoke all on function record_order_funding(uuid,bigint,text,text,text) from public, anon, authenticated;

-- Backfill: open orders that already hold escrowed money get their funding entry.
do $$ declare r record; begin
  for r in select p.order_id, p.id as pay_id, (p.amount * 100)::bigint as minor, p.currency, p.rail::text as rail
           from payments p join orders o on o.id = p.order_id
           where p.status = 'processing' and o.status in ('APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW','DISPUTED','RESOLVED')
  loop perform record_order_funding(r.order_id, r.minor, r.currency, r.rail, r.pay_id::text); end loop;
end $$;

-- Settlements may now pay deal agents / delivery agents / sourcers and refund buyers, with more release reasons.
alter table settlements drop constraint if exists settlements_reason_check;
alter table settlements add constraint settlements_reason_check check (reason in ('buyer_agreed','window_expired','receipt_confirmed','dispute_resolved'));
alter table settlement_lines drop constraint if exists settlement_lines_role_check;
alter table settlement_lines add constraint settlement_lines_role_check check (role in ('buyer','seller','agent','delivery_agent','deal_agent','sourcer','platform'));

-- execute_settlement: same contract as 0019 + (a) buyer fee share must be paid, (b) every line is posted to the ledger in the SAME transaction.
create or replace function execute_settlement(p_order_id uuid, p_reason text, p_escrow_minor bigint, p_lines jsonb, p_final_status text default 'SETTLED')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_order orders%rowtype; v_sum bigint; v_id uuid; l jsonb; v_to text; v_type text; v_role text;
begin
  if p_final_status not in ('SETTLED','REFUNDED') then raise exception 'Invalid final status.'; end if;
  select * into v_order from orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if v_order.status not in ('DELIVERED_PENDING_REVIEW','DISPUTED','RESOLVED') then
    raise exception 'Order is % — not settleable.', v_order.status using errcode = 'check_violation';
  end if;
  if p_reason <> 'dispute_resolved' and v_order.receipt_confirmed_at is null then
    raise exception 'Funds cannot be released before the buyer confirms receipt.' using errcode = 'check_violation';
  end if;
  if coalesce(v_order.delivery_fee, 0) > 0 and v_order.fee_payer in ('buyer_pays','split') and v_order.fee_share_paid_at is null then
    raise exception 'The buyer has not paid their share of the delivery fee.' using errcode = 'check_violation';
  end if;
  select coalesce(sum((x->>'amount_minor')::bigint), 0) into v_sum from jsonb_array_elements(p_lines) x;
  if v_sum <> p_escrow_minor then raise exception 'Settlement lines (%) do not equal escrow (%).', v_sum, p_escrow_minor using errcode = 'check_violation'; end if;

  insert into settlements(order_id, reason, escrow_minor, currency) values (p_order_id, p_reason, p_escrow_minor, v_order.currency) returning id into v_id;
  insert into settlement_lines(settlement_id, role, payee_id, amount_minor)
    select v_id, x->>'role', nullif(x->>'payee_id','')::uuid, (x->>'amount_minor')::bigint from jsonb_array_elements(p_lines) x;

  for l in select * from jsonb_array_elements(p_lines) loop
    continue when (l->>'amount_minor')::bigint <= 0;
    v_role := l->>'role';
    v_to := case when v_role = 'platform' then 'platform_revenue' else 'user_available:' || (l->>'payee_id') end;
    v_type := case v_role when 'seller' then 'seller_payout' when 'deal_agent' then 'deal_agent_commission' when 'agent' then 'delivery_agent_fee'
                          when 'delivery_agent' then 'delivery_agent_fee' when 'sourcer' then 'sourcer_service_fee' when 'buyer' then 'refund' else 'platform_fee' end;
    perform ledger_post_transfer('escrow:' || p_order_id::text, v_to, (l->>'amount_minor')::bigint, v_order.currency, v_type,
                                 'settle:' || v_id::text || ':' || v_role, p_order_id, null, null, v_id);
  end loop;

  update orders set status = p_final_status::order_status, settled_at = now(), settlement_reason = p_reason where id = p_order_id;
  update payments set status = (case when p_final_status = 'REFUNDED' then 'refunded' else 'settled' end)::payment_status, settled_at = now()
    where order_id = p_order_id and status in ('pending','processing');
  return v_id;
end $$;
revoke all on function execute_settlement(uuid, text, bigint, jsonb, text) from public, anon, authenticated;

create table if not exists payout_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  account_holder_name text not null, bank_name text not null, account_identifier text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'), country text not null check (country ~ '^[A-Z]{2}$'),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','pending','verified','rejected')),
  verified_at timestamptz, is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists payout_one_default on payout_profiles(user_id) where is_default;
-- The owner can add/edit details but can never mark their own account verified.
create or replace function payout_profile_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.verification_status := 'unverified'; new.verified_at := null;
  elsif auth.uid() is not null and (new.verification_status is distinct from old.verification_status or new.verified_at is distinct from old.verified_at) then
    raise exception 'Only TES operations can verify a payout account.' using errcode = 'insufficient_privilege';
  elsif new.account_identifier is distinct from old.account_identifier or new.account_holder_name is distinct from old.account_holder_name then
    new.verification_status := 'unverified'; new.verified_at := null;       -- changing the account re-triggers verification
  end if;
  return new;
end $$;
create trigger payout_profile_guard_trg before insert or update on payout_profiles for each row execute function payout_profile_guard();
alter table payout_profiles enable row level security;
create policy payout_owner on payout_profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  payout_profile_id uuid not null references payout_profiles(id),
  amount_minor bigint not null check (amount_minor > 0), currency text not null,
  status text not null default 'requested' check (status in ('requested','processing','completed','failed','rejected')),
  idempotency_key text not null, provider_ref text, failure_reason text,
  requested_at timestamptz not null default now(), processed_at timestamptz, completed_at timestamptz,
  unique (user_id, idempotency_key)
);
alter table withdrawal_requests enable row level security;
create policy withdrawal_owner_select on withdrawal_requests for select using (user_id = auth.uid());

create table if not exists wallet_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id), amount_minor bigint not null check (amount_minor > 0), currency text not null,
  purpose text not null check (purpose in ('sourcing_request')), sourcing_request_id uuid,
  status text not null default 'active' check (status in ('active','released','consumed')),
  created_at timestamptz not null default now(), closed_at timestamptz
);
alter table wallet_reservations enable row level security;
create policy reservation_owner_select on wallet_reservations for select using (user_id = auth.uid());

create table if not exists idempotency_keys (
  key text not null, scope text not null, user_id uuid, response jsonb, created_at timestamptz not null default now(), primary key (scope, key)
);
create table if not exists scheduled_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null check (job_type in ('inspection_release','offer_expiry','sourcing_expiry')),
  run_at timestamptz not null, status text not null default 'pending' check (status in ('pending','running','done','failed')),
  payload jsonb not null default '{}', idempotency_key text not null unique, attempts int not null default 0, last_error text,
  created_at timestamptz not null default now()
);
create index if not exists scheduled_jobs_due on scheduled_jobs(run_at) where status = 'pending';
alter table idempotency_keys enable row level security;
alter table scheduled_jobs enable row level security;   -- service role only

-- ==== 0024_sourcing.sql
-- 0024: Sourcer role — profiles, service areas, markets, requests, offers, quotes, verification, external
-- sellers + purchase evidence, in-app call sessions, configurable category schemas and dispatch weights. Spec §14-§35.

create table if not exists markets (
  id text primary key, name text not null, aliases text[] not null default '{}',
  country text not null check (country ~ '^[A-Z]{2}$'), state text not null, lga text not null, city text not null,
  latitude numeric, longitude numeric, is_active boolean not null default true
);
create table if not exists category_schemas (
  id text primary key, label text not null, fields jsonb not null default '[]', allow_custom_attributes boolean not null default true,
  is_active boolean not null default true, updated_at timestamptz not null default now()
);
insert into category_schemas(id, label, allow_custom_attributes) values
  ('electronics','Electronics',true),('food','Food',true),('meat','Meat',true),('general','General goods',true) on conflict do nothing;

create table if not exists sourcer_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  display_name text not null, verification_status verification_status not null default 'pending',
  categories text[] not null default '{}', languages text[] not null default '{en}', handling text[] not null default '{}',
  is_available boolean not null default true, delivery_coordination boolean not null default false,
  notification_channels text[] not null default '{in_app}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists sourcer_service_areas (
  id uuid primary key default gen_random_uuid(),
  sourcer_id uuid not null references sourcer_profiles(user_id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{2}$'), state text not null, lga text, city text,
  market_id text references markets(id), service_radius_km numeric check (service_radius_km is null or service_radius_km > 0),
  unique (sourcer_id, country, state, lga, city, market_id)
);
create table if not exists worker_performance_metrics (
  user_id uuid not null references profiles(id) on delete cascade, kind text not null check (kind in ('sourcer','delivery')),
  offered int not null default 0, accepted int not null default 0, rejected int not null default 0, expired int not null default 0,
  cancelled_after_accept int not null default 0, completed int not null default 0, failed int not null default 0, disputes int not null default 0,
  avg_response_minutes numeric, avg_completion_minutes numeric, rating numeric check (rating between 0 and 5), last_failure_at timestamptz,
  updated_at timestamptz not null default now(), primary key (user_id, kind)
);
create table if not exists sourcer_dispatch_weight_configs (
  id uuid primary key default gen_random_uuid(), weights jsonb not null, is_active boolean not null default false,
  created_by uuid references profiles(id), note text, created_at timestamptz not null default now()
);
create unique index if not exists sourcer_weights_one_active on sourcer_dispatch_weight_configs(is_active) where is_active;

create table if not exists sourcing_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references profiles(id), client_role text not null check (client_role in ('buyer','seller','agent')),
  category text not null, product_type text not null, description text not null,
  quantity numeric not null check (quantity > 0), unit text,
  attributes jsonb not null default '{}', custom_attributes jsonb not null default '[]',
  market_id text references markets(id), preferred_market_text text,
  country text not null check (country ~ '^[A-Z]{2}$'), state text, lga text, city text,    -- request location WINS over the client's home location
  budget_minor bigint check (budget_minor > 0), max_budget_minor bigint check (max_budget_minor > 0), currency text not null check (currency ~ '^[A-Z]{3}$'),
  required_by date, delivery_destination jsonb not null default '{}',
  verification_requirements text[] not null default '{}', bargaining_mode text not null default 'sourcer' check (bargaining_mode in ('sourcer','client','both')),
  instructions text, notes text, preferred_sourcer_id uuid references profiles(id), communication_preference text not null default 'in_app',
  status text not null default 'DRAFT' check (status in ('DRAFT','SUBMITTED','MATCHING','SOURCER_OFFERED','SOURCER_ACCEPTED','VERIFYING','NEGOTIATING','QUOTE_READY','CLIENT_APPROVAL_REQUIRED','FUNDED','PROCUREMENT_IN_PROGRESS','PURCHASED','DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','REJECTED','CANCELLED','EXPIRED','DISPUTED','PROCUREMENT_FAILED','DELIVERY_FAILED','REFUNDED','RESOLVED')),
  sourcer_id uuid references profiles(id), reserved_minor bigint not null default 0 check (reserved_minor >= 0),
  inspection_period_enabled boolean not null default false, receipt_confirmed_at timestamptz, delivery_order_id uuid references orders(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists sourcing_client_idx on sourcing_requests(client_id, status);
create index if not exists sourcing_sourcer_idx on sourcing_requests(sourcer_id, status);
create table if not exists sourcing_items (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id) on delete cascade,
  description text not null, quantity numeric not null check (quantity > 0), unit text, attributes jsonb not null default '{}'
);
create table if not exists sourcing_offers (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id) on delete cascade,
  sourcer_id uuid not null references profiles(id), rank int not null, score numeric not null, score_breakdown jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','offered','accepted','rejected','expired','cancelled')),
  expected_fee_minor bigint, offered_at timestamptz, responded_at timestamptz, expires_at timestamptz, reject_reason text,
  unique (request_id, sourcer_id)
);
create table if not exists sourcing_events (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  actor_id uuid references profiles(id), from_status text, to_status text not null, reason text, metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table if not exists sourcing_quotes (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  version int not null, proposed_by uuid not null references profiles(id), proposer_role text not null check (proposer_role in ('sourcer','client')),
  goods_cost_minor bigint not null check (goods_cost_minor >= 0), sourcer_fee_minor bigint not null check (sourcer_fee_minor >= 0),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0), platform_fee_minor bigint not null default 0 check (platform_fee_minor >= 0),
  charges_minor bigint not null default 0 check (charges_minor >= 0), quantity numeric, delivery_terms text, quality_terms text, seller_terms text,
  expires_at timestamptz, parent_quote_id uuid references sourcing_quotes(id), created_at timestamptz not null default now(),
  unique (request_id, version)
);
create table if not exists sourcing_quote_responses (        -- accept / reject / counter recorded separately: quotes stay immutable
  id uuid primary key default gen_random_uuid(), quote_id uuid not null references sourcing_quotes(id), responder_id uuid not null references profiles(id),
  decision text not null check (decision in ('accepted','rejected','countered','expired')), created_at timestamptz not null default now(), snapshot jsonb
);
create unique index if not exists one_acceptance_per_quote on sourcing_quote_responses(quote_id) where decision = 'accepted';
create table if not exists sourcing_verifications (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  sourcer_id uuid not null references profiles(id), client_id uuid not null references profiles(id),
  target_item text not null, evidence jsonb not null default '[]', notes text,
  outcome text not null default 'pending' check (outcome in ('pending','verified_by_sourcer','rejected_by_sourcer','more_evidence_requested')),
  client_ack text not null default 'pending' check (client_ack in ('pending','approved','rejected','more_evidence','negotiate','change_spec')),
  created_at timestamptz not null default now(), acknowledged_at timestamptz
);
create table if not exists external_sellers (
  id uuid primary key default gen_random_uuid(), created_by uuid not null references profiles(id),
  name text not null, business_name text, market_id text references markets(id), location text, phone text, categories text[] not null default '{}',
  linked_seller_id uuid references profiles(id), created_at timestamptz not null default now()
);
create table if not exists external_purchase_records (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  external_seller_id uuid not null references external_sellers(id), recorded_by uuid not null references profiles(id),
  purchase_date date not null, amount_minor bigint not null check (amount_minor >= 0), currency text not null,
  payment_method text not null check (payment_method in ('cash','bank_transfer','pos','other')), receipt_number text, product text, notes text,
  external_seller_payment_status text not null default 'pending' check (external_seller_payment_status in ('not_required','pending','paid','partially_paid','disputed','unknown')),
  created_at timestamptz not null default now()
);
create table if not exists external_purchase_evidence (
  id uuid primary key default gen_random_uuid(), record_id uuid not null references external_purchase_records(id),
  kind text not null check (kind in ('receipt','bank_transfer_proof','pos_receipt','cash_receipt','invoice','other')),
  storage_path text not null, uploaded_by uuid not null references profiles(id), created_at timestamptz not null default now()
);
create table if not exists dispatch_scores (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('sourcer','delivery')), subject_id uuid not null,
  request_id uuid, order_id uuid, score numeric not null, breakdown jsonb not null default '{}', computed_at timestamptz not null default now()
);
create table if not exists call_sessions (               -- in-app voice/video abstraction; NO recording columns by design
  id uuid primary key default gen_random_uuid(), conversation_id uuid references conversations(id),
  sourcing_request_id uuid references sourcing_requests(id), order_id uuid references orders(id), deal_id uuid references deals(id),
  kind text not null check (kind in ('voice','video')), provider text not null default 'unconfigured',
  status text not null default 'created' check (status in ('created','ringing','active','ended','missed','failed')),
  created_by uuid not null references profiles(id), started_at timestamptz, ended_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists call_participants (
  call_id uuid not null references call_sessions(id) on delete cascade, user_id uuid not null references profiles(id),
  consent_at timestamptz, joined_at timestamptz, left_at timestamptz, primary key (call_id, user_id)
);
create table if not exists message_attachments (
  id uuid primary key default gen_random_uuid(), message_id uuid not null references messages(id) on delete cascade,
  storage_path text not null, mime_type text, size_bytes bigint, created_at timestamptz not null default now()
);

-- Immutable histories
create trigger sourcing_events_append_only before update or delete on sourcing_events for each row execute function block_ledger_mutation();
create trigger sourcing_quotes_append_only before update or delete on sourcing_quotes for each row execute function block_ledger_mutation();
create trigger sourcing_quote_responses_append_only before update or delete on sourcing_quote_responses for each row execute function block_ledger_mutation();

-- RLS: deny by default; writes happen only in Edge Functions (service role).
alter table markets enable row level security; alter table category_schemas enable row level security;
alter table sourcer_profiles enable row level security; alter table sourcer_service_areas enable row level security;
alter table worker_performance_metrics enable row level security; alter table sourcer_dispatch_weight_configs enable row level security;
alter table sourcing_requests enable row level security; alter table sourcing_items enable row level security; alter table sourcing_offers enable row level security;
alter table sourcing_events enable row level security; alter table sourcing_quotes enable row level security; alter table sourcing_quote_responses enable row level security;
alter table sourcing_verifications enable row level security; alter table external_sellers enable row level security;
alter table external_purchase_records enable row level security; alter table external_purchase_evidence enable row level security;
alter table dispatch_scores enable row level security; alter table call_sessions enable row level security;
alter table call_participants enable row level security; alter table message_attachments enable row level security;

create policy markets_read on markets for select using (auth.uid() is not null);
create policy category_schemas_read on category_schemas for select using (auth.uid() is not null and is_active);
create policy sourcer_profiles_read on sourcer_profiles for select using (auth.uid() is not null);          -- the client must see a Sourcer's identity before engaging
create policy sourcer_profiles_owner on sourcer_profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy sourcer_areas_read on sourcer_service_areas for select using (auth.uid() is not null);
create policy sourcer_areas_owner on sourcer_service_areas for all using (sourcer_id = auth.uid()) with check (sourcer_id = auth.uid());
create policy metrics_owner on worker_performance_metrics for select using (user_id = auth.uid());

create or replace function is_sourcing_party(p_request uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from sourcing_requests r where r.id = p_request and (r.client_id = auth.uid() or r.sourcer_id = auth.uid()
     or exists (select 1 from sourcing_offers o where o.request_id = r.id and o.sourcer_id = auth.uid() and o.status in ('offered','accepted'))))
$$;
create policy sourcing_requests_party on sourcing_requests for select using (is_sourcing_party(id));
create policy sourcing_items_party on sourcing_items for select using (is_sourcing_party(request_id));
create policy sourcing_offers_party on sourcing_offers for select using (sourcer_id = auth.uid() or exists (select 1 from sourcing_requests r where r.id = request_id and r.client_id = auth.uid()));
create policy sourcing_events_party on sourcing_events for select using (is_sourcing_party(request_id));
create policy sourcing_quotes_party on sourcing_quotes for select using (is_sourcing_party(request_id));
create policy sourcing_quote_responses_party on sourcing_quote_responses for select using (exists (select 1 from sourcing_quotes q where q.id = quote_id and is_sourcing_party(q.request_id)));
create policy sourcing_verifications_party on sourcing_verifications for select using (is_sourcing_party(request_id));
create policy external_sellers_owner on external_sellers for select using (created_by = auth.uid());
create policy external_purchase_party on external_purchase_records for select using (is_sourcing_party(request_id));
create policy external_evidence_party on external_purchase_evidence for select using (exists (select 1 from external_purchase_records p where p.id = record_id and is_sourcing_party(p.request_id)));
create policy call_sessions_party on call_sessions for select using (created_by = auth.uid() or exists (select 1 from call_participants c where c.call_id = id and c.user_id = auth.uid()));
create policy call_participants_self on call_participants for select using (user_id = auth.uid());
create policy attachments_member on message_attachments for select using (exists (select 1 from messages m join conversation_participants cp on cp.conversation_id = m.conversation_id where m.id = message_id and cp.user_id = auth.uid()));
-- dispatch_scores, sourcer_dispatch_weight_configs: no policies = service role / admin functions only.

-- ==== 0025_sourcing_fulfilment_atomic_ledger.sql
-- 0025: sourcing fulfilment (purchase -> delivery -> receipt -> settlement) + an ATOMIC multi-transfer ledger call.

-- Settling a sourcing request moves money to several parties at once. Posting them one RPC at a time could leave a half-settled
-- request if the connection dropped midway; this wraps them in ONE function (= one transaction). Still idempotent per key.
create or replace function ledger_post_batch(p_transfers jsonb) returns int language plpgsql security definer set search_path = public as $$
declare t jsonb; n int := 0;
begin
  for t in select * from jsonb_array_elements(p_transfers) loop
    perform ledger_post_transfer(t->>'from', t->>'to', (t->>'amount')::bigint, t->>'currency', t->>'type', t->>'key',
      nullif(t->>'order','')::uuid, nullif(t->>'sourcing','')::uuid, null, null, coalesce(t->'meta', '{}'::jsonb));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function ledger_post_batch(jsonb) from public, anon, authenticated;

alter table sourcing_requests
  add column if not exists actual_goods_minor bigint check (actual_goods_minor >= 0),
  add column if not exists purchased_at timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists quoted_goods_minor bigint,
  add column if not exists quoted_sourcer_fee_minor bigint,
  add column if not exists quoted_delivery_fee_minor bigint,
  add column if not exists quoted_platform_fee_minor bigint,
  add column if not exists escrow_minor bigint;

-- One purchase record per request: the Sourcer records what they ACTUALLY paid; it can be corrected only by ops.
create unique index if not exists external_purchase_one_per_request on external_purchase_records(request_id);

-- ==== 0026_wallet_topups.sql
-- 0026: wallet top-ups (money in). Intents are created by the server only; the ledger is credited only from a VERIFIED provider event.
create table if not exists topup_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  reference text not null unique,                              -- our reference, sent to the provider
  provider text not null default 'paystack',
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending','credited','failed','abandoned')),
  created_at timestamptz not null default now(),
  credited_at timestamptz
);
create index if not exists topup_intents_user_idx on topup_intents(user_id, created_at desc);

-- Provider events we've already handled: the unique key is what makes webhook retries harmless.
create table if not exists payment_webhook_events (
  provider text not null, event_id text not null,
  reference text, outcome text not null, received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

alter table topup_intents enable row level security;
alter table payment_webhook_events enable row level security;
create policy topup_intents_select_own on topup_intents for select using (user_id = auth.uid());
-- No insert/update policies and none at all on payment_webhook_events: only Edge Functions (service role) write these.

-- ==== 0027_verification_enum.sql
-- 0027: Sourcer verification can now end in 'rejected' or 'suspended'. Separate file on purpose (like 0021): a new enum value
-- cannot be used in the same transaction that adds it, and 0028 uses these values.
alter type verification_status add value if not exists 'rejected';
alter type verification_status add value if not exists 'suspended';

-- ==== 0028_governance.sql
-- 0028: governance — Sourcer verification (operations review), Sourcer self-service profile, admin-published Sourcer
-- weights and category schemas, and an admin-readable audit trail. Spec §14–§16, §17–§19, §23, §51.
-- Rules are the SAME as supabase/functions/_shared/governance.ts (the browser previews what the database enforces).

-- (The 'rejected' / 'suspended' verification_status values are added in 0027, a separate file, so they're usable here.)

alter table sourcer_profiles
  add column if not exists verification_note text,          -- shown to the Sourcer (why rejected / suspended)
  add column if not exists application_note text,           -- what the Sourcer told operations when they applied
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references profiles(id);

-- A Sourcer can edit their own profile but can NEVER change their verification. Only security-definer functions (run as the table owner) may.
create or replace function sourcer_profile_guard() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.verification_status := 'unverified'; new.verification_note := null; new.application_note := null; new.submitted_at := null; new.reviewed_at := null; new.reviewed_by := null;
    elsif new.verification_status is distinct from old.verification_status or new.verification_note is distinct from old.verification_note
       or new.application_note is distinct from old.application_note or new.submitted_at is distinct from old.submitted_at
       or new.reviewed_at is distinct from old.reviewed_at or new.reviewed_by is distinct from old.reviewed_by then
      raise exception 'Only TES operations can change a Sourcer''s verification.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sourcer_profile_guard_trg on sourcer_profiles;
create trigger sourcer_profile_guard_trg before insert or update on sourcer_profiles for each row execute function sourcer_profile_guard();
-- Profile edits go through save_sourcer_profile (atomic with service areas); direct inserts are no longer needed from the client.
drop policy if exists sourcer_profiles_owner on sourcer_profiles;
create policy sourcer_profiles_owner on sourcer_profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Admins can read the audit trail (everyone else: no policy = no access).
drop policy if exists audit_admin_read on audit_log;
create policy audit_admin_read on audit_log for select using (exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
create index if not exists audit_log_created_idx on audit_log(created_at desc);

-- ------------------------------------------------------------------ Sourcer self-service
create or replace function save_sourcer_profile(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_exists boolean; v_area jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'sourcer') then raise exception 'Only Sourcers have a Sourcer profile.'; end if;
  if length(trim(coalesce(p->>'displayName',''))) < 2 then raise exception 'Enter the name clients will see.'; end if;
  if jsonb_array_length(coalesce(p->'categories','[]')) = 0 then raise exception 'Choose at least one category you can buy.'; end if;
  if jsonb_array_length(coalesce(p->'languages','[]')) = 0 then raise exception 'Choose at least one language you can work in.'; end if;
  if jsonb_array_length(coalesce(p->'areas','[]')) = 0 then raise exception 'Add at least one market or area you buy in.'; end if;
  if exists (select 1 from jsonb_array_elements_text(p->'categories') c where c not in (select id from category_schemas where is_active)) then raise exception 'One of the chosen categories doesn''t exist.'; end if;
  select exists (select 1 from sourcer_profiles where user_id = v_uid) into v_exists;
  insert into sourcer_profiles(user_id, display_name, categories, languages, handling, is_available)
    values (v_uid, trim(p->>'displayName'), array(select jsonb_array_elements_text(p->'categories')), array(select jsonb_array_elements_text(p->'languages')),
            array(select jsonb_array_elements_text(coalesce(p->'handling','[]'))), coalesce((p->>'isAvailable')::boolean, true))
  on conflict (user_id) do update set display_name = excluded.display_name, categories = excluded.categories, languages = excluded.languages,
            handling = excluded.handling, is_available = excluded.is_available, updated_at = now();
  delete from sourcer_service_areas where sourcer_id = v_uid;
  for v_area in select * from jsonb_array_elements(p->'areas') loop
    insert into sourcer_service_areas(sourcer_id, country, state, lga, city, market_id, service_radius_km)
      values (v_uid, coalesce(v_area->>'country','NG'), v_area->>'state', nullif(v_area->>'lga',''), nullif(v_area->>'city',''), nullif(v_area->>'marketId',''), nullif(v_area->>'radiusKm','')::numeric)
      on conflict do nothing;
  end loop;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (v_uid, case when v_exists then 'SOURCER_PROFILE_UPDATED' else 'SOURCER_REGISTERED' end, 'sourcer', v_uid, jsonb_build_object('summary', trim(p->>'displayName') || case when v_exists then ' updated their profile' else ' registered as a Sourcer' end));
end $$;

create or replace function submit_sourcer_verification(p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_status text;
begin
  if length(trim(coalesce(p_note,''))) < 10 then raise exception 'Tell operations a little about your business (at least a sentence) so they can review it.'; end if;
  select verification_status::text into v_status from sourcer_profiles where user_id = v_uid for update;
  if v_status is null then raise exception 'Set up your Sourcer profile first.'; end if;
  if v_status not in ('unverified','rejected') then raise exception 'A Sourcer who is % can''t be submitted for review.', v_status; end if;
  update sourcer_profiles set verification_status = 'pending', application_note = trim(p_note), submitted_at = now(), verification_note = null where user_id = v_uid;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'SOURCER_SUBMITTED', 'sourcer', v_uid, jsonb_build_object('summary', 'Submitted for verification'));
end $$;

-- ------------------------------------------------------------------ Operations review (approve / reject / suspend / reinstate)
create or replace function admin_review_sourcer(p_user uuid, p_action text, p_note text) returns text language plpgsql security definer set search_path = public as $$
declare v_from text; v_to text; v_name text;
begin
  perform assert_platform_admin();
  if p_user = auth.uid() then raise exception 'You can''t review your own application.'; end if;
  select verification_status::text, display_name into v_from, v_name from sourcer_profiles where user_id = p_user for update;
  if v_from is null then raise exception 'Sourcer not found.'; end if;
  if p_action in ('reject','suspend') and length(trim(coalesce(p_note,''))) = 0 then raise exception 'Explain why — the Sourcer will see this.'; end if;
  v_to := case when p_action = 'approve' and v_from = 'pending' then 'verified'
               when p_action = 'reject' and v_from = 'pending' then 'rejected'
               when p_action = 'suspend' and v_from in ('verified','pending') then 'suspended'
               when p_action = 'reinstate' and v_from = 'suspended' then 'verified' end;
  if v_to is null then raise exception 'A Sourcer who is % can''t be %.', v_from, p_action || 'd'; end if;
  update sourcer_profiles set verification_status = v_to::verification_status, verification_note = nullif(trim(coalesce(p_note,'')),''), reviewed_at = now(), reviewed_by = auth.uid() where user_id = p_user;
  insert into notifications(user_id, event_type, title, body)
    values (p_user, 'order_status_change', 'Verification ' || p_action || 'd',
            case p_action when 'approve' then 'You''re verified. Clients can see the badge and you''ll rank higher for offers.' when 'reinstate' then 'Your account is reinstated and verified again.' else coalesce(p_note,'') end);
  insert into audit_log(actor_user_id, action, entity_type, entity_id, before_state, after_state)
    values (auth.uid(), 'SOURCER_' || upper(p_action || case p_action when 'approve' then 'D' when 'reject' then 'ED' when 'suspend' then 'ED' else 'D' end), 'sourcer', p_user,
            jsonb_build_object('status', v_from), jsonb_build_object('status', v_to, 'summary', v_name || ': ' || v_from || ' → ' || v_to || coalesce(' — ' || nullif(trim(p_note),''), '')));
  return v_to;
end $$;

-- ------------------------------------------------------------------ admin-published Sourcer weights + category schemas
create or replace function admin_publish_sourcer_weights(p jsonb, p_note text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; k text;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note),'') = '' then raise exception 'A note explaining the change is required.'; end if;
  foreach k in array array['availability','marketMatch','categoryMatch','proximity','acceptance','completion','rating','responseTime','languageMatch','verification','disputePenalty','workloadPenalty','recentFailurePenalty','proximityScaleKm','maxWorkload','offerTimeoutMinutes'] loop
    if p->k is null or jsonb_typeof(p->k) <> 'number' or (p->>k)::numeric < 0 then raise exception '% must be a non-negative number.', k; end if;
  end loop;
  if (p->>'offerTimeoutMinutes')::numeric < 1 then raise exception 'The offer timeout must be at least 1 minute.'; end if;
  update sourcer_dispatch_weight_configs set is_active = false where is_active;
  insert into sourcer_dispatch_weight_configs(weights, is_active, created_by, note) values (p, true, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (auth.uid(), 'SOURCER_WEIGHTS_PUBLISHED', 'sourcer_dispatch_config', v_id, jsonb_build_object('summary', 'Sourcer dispatch weights published — ' || p_note, 'weights', p));
  return v_id;
end $$;

create table if not exists category_schema_versions (
  id uuid primary key default gen_random_uuid(), category_id text not null, label text not null, fields jsonb not null,
  allow_custom_attributes boolean not null default true, note text not null, created_by uuid references profiles(id), created_at timestamptz not null default now()
);
create index if not exists category_schema_versions_cat_idx on category_schema_versions(category_id, created_at desc);
alter table category_schema_versions enable row level security;
create policy category_versions_admin_read on category_schema_versions for select using (exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

create or replace function admin_publish_category_schema(p jsonb, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_id text := p->>'id'; v_new boolean;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note),'') = '' then raise exception 'A note explaining the change is required.'; end if;
  if v_id is null or v_id !~ '^[a-z][a-z0-9_]{1,29}$' then raise exception 'The category id must be lowercase letters, digits or underscores, starting with a letter (2–30 characters).'; end if;
  if length(trim(coalesce(p->>'label',''))) = 0 then raise exception 'Give the category a name clients will see.'; end if;
  if jsonb_typeof(p->'fields') <> 'array' or jsonb_array_length(p->'fields') > 25 then raise exception 'A category can have at most 25 fields.'; end if;
  if (select count(distinct f->>'key') <> count(*) from jsonb_array_elements(p->'fields') f) then raise exception 'Field keys must be unique.'; end if;
  select not exists (select 1 from category_schemas where id = v_id) into v_new;
  insert into category_schemas(id, label, fields, allow_custom_attributes, is_active, updated_at)
    values (v_id, trim(p->>'label'), p->'fields', coalesce((p->>'allowCustomAttributes')::boolean, true), true, now())
  on conflict (id) do update set label = excluded.label, fields = excluded.fields, allow_custom_attributes = excluded.allow_custom_attributes, is_active = true, updated_at = now();
  insert into category_schema_versions(category_id, label, fields, allow_custom_attributes, note, created_by)
    values (v_id, trim(p->>'label'), p->'fields', coalesce((p->>'allowCustomAttributes')::boolean, true), p_note, auth.uid());
  insert into audit_log(actor_user_id, action, entity_type, after_state)
    values (auth.uid(), 'CATEGORY_SCHEMA_PUBLISHED', 'category_schema', jsonb_build_object('summary', case when v_new then 'New category "' else 'Category "' end || trim(p->>'label') || '" published — ' || p_note, 'category', v_id));
end $$;
-- (The full field-by-field rules — dependencies, option uniqueness — are enforced by the admin screen and the Edge Function copy of governance.ts; the database keeps the structural guarantees.)

revoke all on function save_sourcer_profile(jsonb), submit_sourcer_verification(text), admin_review_sourcer(uuid, text, text), admin_publish_sourcer_weights(jsonb, text), admin_publish_category_schema(jsonb, text) from public, anon;
grant execute on function save_sourcer_profile(jsonb), submit_sourcer_verification(text), admin_review_sourcer(uuid, text, text), admin_publish_sourcer_weights(jsonb, text), admin_publish_category_schema(jsonb, text) to authenticated;

-- ==== 0029_sourcing_collaboration.sql
-- 0029: Sourcing collaboration — verification session (§25), purchase evidence + reusable external sellers (§28–§32),
-- messages (§24/§36) and request rate limiting (§47). Rules mirror supabase/functions/_shared/collaboration.ts.

-- Verification sessions: add an outcome for "I need more from you", the client's note, and make "answered" explicit.
alter table sourcing_verifications drop constraint if exists sourcing_verifications_outcome_check;
alter table sourcing_verifications add constraint sourcing_verifications_outcome_check check (outcome in ('pending','verified_by_sourcer','rejected_by_sourcer','more_evidence_requested'));
alter table sourcing_verifications add column if not exists client_note text;
create unique index if not exists one_open_verification on sourcing_verifications(request_id) where client_ack = 'pending' and outcome <> 'more_evidence_requested';

-- Evidence bucket (private). Files are stored under <request id>/<uuid>-<name>; only the two parties of the request can read them.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('sourcing-evidence', 'sourcing-evidence', false, 52428800, array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm','application/pdf'])
  on conflict (id) do nothing;
create policy sourcing_evidence_read on storage.objects for select using (
  bucket_id = 'sourcing-evidence' and is_sourcing_party(((storage.foldername(name))[1])::uuid));
create policy sourcing_evidence_write on storage.objects for insert with check (
  bucket_id = 'sourcing-evidence' and is_sourcing_party(((storage.foldername(name))[1])::uuid));

-- Reusable market-seller directory: one entry per (Sourcer, name), so the same stall isn't re-typed on every purchase.
alter table external_sellers add column if not exists name_key text generated always as (lower(trim(name))) stored;
create unique index if not exists external_sellers_creator_name on external_sellers(created_by, name_key);
alter table external_purchase_evidence add column if not exists caption text, add column if not exists mime text, add column if not exists size_bytes bigint;
create unique index if not exists one_purchase_per_request on external_purchase_records(request_id);

-- Messages between the client and the Sourcer on a request. Insert only through send-sourcing-message (service role).
create table if not exists sourcing_messages (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id) on delete cascade,
  sender_id uuid not null references profiles(id), body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists sourcing_messages_req_idx on sourcing_messages(request_id, created_at);
alter table sourcing_messages enable row level security;
create policy sourcing_messages_party on sourcing_messages for select using (is_sourcing_party(request_id));

-- Rate limiting (§47): a counter the Edge Functions consult. Sliding window over recent rows; old rows are pruned opportunistically.
create table if not exists rate_limit_events (
  id bigint generated always as identity primary key, user_id uuid not null, bucket text not null, at timestamptz not null default now()
);
create index if not exists rate_limit_events_idx on rate_limit_events(user_id, bucket, at desc);
alter table rate_limit_events enable row level security;      -- no policies: service role only
create or replace function rate_limit_hit(p_user uuid, p_bucket text, p_limit int, p_window_seconds int) returns int language plpgsql security definer set search_path = public as $$
declare v_count int; v_oldest timestamptz;
begin
  delete from rate_limit_events where at < now() - interval '1 day';
  select count(*), min(at) into v_count, v_oldest from rate_limit_events where user_id = p_user and bucket = p_bucket and at > now() - make_interval(secs => p_window_seconds);
  if v_count >= p_limit then return greatest(1, ceil(extract(epoch from (v_oldest + make_interval(secs => p_window_seconds) - now())))::int); end if;   -- seconds to wait
  insert into rate_limit_events(user_id, bucket) values (p_user, p_bucket);
  return 0;
end $$;
revoke all on function rate_limit_hit(uuid, text, int, int) from public, anon, authenticated;

-- ==== 0030_delivery_protocol.sql
-- 0030 — delivery confirmation protocol (spec §5, §7).
-- The agent's handover report and the buyer's receipt report stay separate rows. Flags derived from them are advisory only.
alter table delivery_evidence
  add column if not exists recipient_name text,
  add column if not exists signature_data text check (signature_data is null or (signature_data like 'data:image/png;base64,%' and length(signature_data) <= 40000)),
  add column if not exists evidence jsonb not null default '[]',
  add column if not exists location_accuracy_m numeric;
alter table delivery_receipt_confirmations
  add column if not exists evidence jsonb not null default '[]';

-- One read for everything the order screens need beyond order_summaries. security_invoker: RLS on the base tables applies.
drop view if exists order_extras;
create view order_extras with (security_invoker = true) as
select o.id as order_id,
  coalesce((select sum(i.quantity) from order_items i where i.order_id = o.id), 1) as quantity,
  o.delivery_requirements, o.special_handling_instructions as special_handling,
  o.delivery_latitude, o.delivery_longitude,
  (select to_jsonb(e) - 'photo_path' from (select condition, quantity_delivered, recipient_name, note, (signature_data is not null) as has_signature, signature_data, evidence, latitude, longitude, location_accuracy_m, created_at as recorded_at from delivery_evidence d where d.order_id = o.id limit 1) e) as handover,
  (select to_jsonb(r) from (select quantity_confirmed, condition, note, confirmed_at as recorded_at from delivery_receipt_confirmations c where c.order_id = o.id limit 1) r) as receipt
from orders o;
grant select on order_extras to authenticated;

-- Private bucket for handover / receipt photos. Folder = order id; only that order's buyer, seller and agent can read or write.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('delivery-evidence', 'delivery-evidence', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
  on conflict (id) do nothing;
create policy delivery_evidence_read on storage.objects for select using (
  bucket_id = 'delivery-evidence' and exists (select 1 from orders o where o.id = ((storage.foldername(name))[1])::uuid and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
create policy delivery_evidence_write on storage.objects for insert with check (
  bucket_id = 'delivery-evidence' and exists (select 1 from orders o where o.id = ((storage.foldername(name))[1])::uuid and auth.uid() in (o.buyer_id, o.agent_id)));

-- ==== 0031_dispute_evidence.sql
-- 0031 — dispute evidence workflow (spec §39). Append-only thread per disputed order.
create table if not exists dispute_entries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  author_id uuid not null references profiles(id),
  author_role text not null check (author_role in ('buyer','seller','agent','admin')),
  kind text not null check (kind in ('statement','info_request')),
  body text not null default '' check (char_length(body) <= 2000),
  evidence jsonb not null default '[]',
  asked_of text check (asked_of in ('buyer','seller','agent')),
  created_at timestamptz not null default now(),
  check (kind <> 'info_request' or (asked_of is not null and author_role = 'admin'))
);
create index if not exists dispute_entries_order_idx on dispute_entries(order_id, created_at);
create trigger dispute_entries_append_only before update or delete on dispute_entries for each row execute function block_ledger_mutation();
alter table dispute_entries enable row level security;
-- Parties and admins read the thread; every write goes through the add-dispute-entry function (service role).
create policy dispute_entries_read on dispute_entries for select using (
  exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id))
  or exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
-- Dispute photos live in the same private bucket as handover photos (folder = order id); admins may read them too.
create policy delivery_evidence_admin_read on storage.objects for select using (
  bucket_id = 'delivery-evidence' and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
-- Parties may also upload while the order is disputed (the seller is not covered by the handover write policy).
create policy delivery_evidence_dispute_write on storage.objects for insert with check (
  bucket_id = 'delivery-evidence' and exists (select 1 from orders o where o.id = ((storage.foldername(name))[1])::uuid and o.status = 'DISPUTED' and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));

-- Realtime (§45): sourcing screens and dispute threads update without a refresh. RLS still filters every payload.
do $$ declare t text; begin
  foreach t in array array['sourcing_requests','sourcing_events','sourcing_verifications','sourcing_messages','sourcing_offers','dispute_entries'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

-- ==== 0032_request_location.sql
-- 0032 — geocoded sourcing request location (spec §34). The market is still what Sourcers are matched on; a located request without a market is mapped to the nearest one.
alter table sourcing_requests
  add column if not exists location_text text,
  add column if not exists location_lat double precision check (location_lat is null or location_lat between -90 and 90),
  add column if not exists location_lng double precision check (location_lng is null or location_lng between -180 and 180),
  add column if not exists market_auto_resolved boolean not null default false;

-- ==== 0033_payout_provider.sql
-- 0033 — payout provider plumbing (spec §13). Money still only leaves through ledger holds + a signed provider webhook.
alter table payout_profiles add column if not exists provider_recipient_code text;
alter table withdrawal_requests add column if not exists provider_status text, add column if not exists updated_at timestamptz not null default now();
-- Only the service role writes provider fields; the owner policy on payout_profiles is "for all", so lock the column.
create or replace function payout_provider_field_guard() returns trigger language plpgsql as $$
begin
  if new.provider_recipient_code is distinct from old.provider_recipient_code and coalesce(auth.role(), 'service_role') <> 'service_role' then
    raise exception 'The payout recipient can only be set by the server.';
  end if;
  -- changing the account details invalidates the provider recipient
  if (new.account_identifier, new.bank_name, new.account_holder_name) is distinct from (old.account_identifier, old.bank_name, old.account_holder_name) then
    new.provider_recipient_code := null;
  end if;
  return new;
end $$;
drop trigger if exists payout_provider_field_guard on payout_profiles;
create trigger payout_provider_field_guard before update on payout_profiles for each row execute function payout_provider_field_guard();
create index if not exists withdrawal_requests_status_idx on withdrawal_requests(status, requested_at);

-- ==== 0034_sourcing_dispute_evidence.sql
-- 0034 — the dispute evidence thread also serves sourcing requests (spec §39).
alter table dispute_entries alter column order_id drop not null;
alter table dispute_entries add column if not exists sourcing_request_id uuid references sourcing_requests(id);
alter table dispute_entries drop constraint if exists dispute_entries_subject_chk;
alter table dispute_entries add constraint dispute_entries_subject_chk check ((order_id is not null)::int + (sourcing_request_id is not null)::int = 1);
alter table dispute_entries drop constraint if exists dispute_entries_author_role_check;
alter table dispute_entries add constraint dispute_entries_author_role_check check (author_role in ('buyer','seller','agent','client','sourcer','admin'));
alter table dispute_entries drop constraint if exists dispute_entries_asked_of_check;
alter table dispute_entries add constraint dispute_entries_asked_of_check check (asked_of is null or asked_of in ('buyer','seller','agent','client','sourcer'));
create index if not exists dispute_entries_sourcing_idx on dispute_entries(sourcing_request_id, created_at);
drop policy if exists dispute_entries_read on dispute_entries;
create policy dispute_entries_read on dispute_entries for select using (
  exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id))
  or exists (select 1 from sourcing_requests r where r.id = sourcing_request_id and auth.uid() in (r.client_id, r.sourcer_id))
  or exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
-- Sourcing evidence photos: admins can read the private bucket too (parties already can via is_sourcing_party).
create policy sourcing_evidence_admin_read on storage.objects for select using (
  bucket_id = 'sourcing-evidence' and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

-- ==== 0035_channel_delivery.sql
-- 0035 — outbound WhatsApp / Telegram delivery (spec §23, §46).
-- Every notification — whichever function created it — gets a queued delivery per channel the user BOTH enabled for that event AND has connected.
-- The `deliver-notifications` worker sends them. In-app delivery is the notification row itself.
alter table notification_deliveries add column if not exists next_attempt_at timestamptz not null default now();
create unique index if not exists notification_deliveries_one_per_channel on notification_deliveries(notification_id, channel);
create index if not exists notification_deliveries_due_idx on notification_deliveries(next_attempt_at) where status = 'queued';

create or replace function queue_notification_deliveries() returns trigger language plpgsql security definer set search_path = public as $$
declare v_prefs notification_preferences%rowtype; v_ch channel_type;
begin
  select * into v_prefs from notification_preferences where user_id = new.user_id and event_type = new.event_type;
  if not found then return new; end if;                    -- no preference row = in-app only (defaults live in the repository layer)
  foreach v_ch in array array['whatsapp','telegram']::channel_type[] loop
    if (v_ch = 'whatsapp' and v_prefs.whatsapp) or (v_ch = 'telegram' and v_prefs.telegram) then
      if exists (select 1 from channel_connections c where c.user_id = new.user_id and c.channel = v_ch and c.status = 'connected') then
        insert into notification_deliveries(notification_id, channel, status) values (new.id, v_ch, 'queued') on conflict do nothing;
      end if;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists notifications_queue_deliveries on notifications;
create trigger notifications_queue_deliveries after insert on notifications for each row execute function queue_notification_deliveries();

-- ==== 0036_call_sessions.sql
-- 0036 — in-app voice/video call sessions (spec §24). The room lives at the provider; this table is the access list and the record.
-- Migration 0024 created an earlier, never-used shape of call_sessions (+ call_participants). Nothing wrote to it, so it is replaced here;
-- if (unexpectedly) it holds rows, stop rather than silently dropping them.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'call_sessions' and column_name = 'created_by') then
    if exists (select 1 from call_sessions) then raise exception 'call_sessions (old shape) contains rows; migrate them before applying 0036.'; end if;
    drop policy if exists call_sessions_party on call_sessions;
    drop table if exists call_participants;
    drop table call_sessions;
  end if;
end $$;
create table if not exists call_sessions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders(id), deal_id uuid references deals(id),
  started_by uuid not null references profiles(id),
  kind text not null check (kind in ('audio','video')),
  room_name text not null unique,
  status text not null default 'ringing' check (status in ('ringing','active','ended')),
  participants uuid[] not null,
  started_at timestamptz not null default now(), answered_at timestamptz, ended_at timestamptz,
  expires_at timestamptz not null,
  check ((order_id is not null)::int + (deal_id is not null)::int = 1)
);
create index if not exists call_sessions_order_idx on call_sessions(order_id, started_at desc);
alter table call_sessions enable row level security;
create policy call_sessions_participant_read on call_sessions for select using (auth.uid() = any(participants));
-- Writes only through the call-session function (service role).

-- ==== 0037_profile_privilege_guards.sql
-- 0037: SECURITY — stop users from promoting or verifying themselves, and give operations a way to review accounts.
--
-- The row-level-security update policies on profiles / seller_profiles / agent_profiles let a signed-in user change ANY column of their OWN
-- row. That meant a user could:
--   * set profiles.is_platform_admin = true (become an administrator) or change profiles.role,
--   * set verification_status = 'verified' on their own profile / seller profile / transporter (agent) profile, passing the delivery-dispatch
--     "verified" filter, and
--   * write their own transporter rating / completion counters (rigging dispatch ranking) or seller trust score / on-time rate.
-- Fix: triggers that refuse those changes when the caller is an end user. Service-role code (Edge Functions, migrations) has no end-user uid,
-- so server logic is unaffected; platform administrators may still make these changes (they go through the audited functions below).
-- Note: the internal identifier for the Transporter role remains 'agent' (enum value, table names) so historical records stay valid;
-- people only ever see the word "Transporter".

create or replace function caller_is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from profiles where id = auth.uid()), false)
$$;

create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not caller_is_platform_admin() then
    if new.role is distinct from old.role or new.is_platform_admin is distinct from old.is_platform_admin or new.verification_status is distinct from old.verification_status then
      raise exception 'Only TES operations can change role, admin access or verification.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_trg on profiles;
create trigger profiles_guard_trg before update on profiles for each row execute function profiles_guard();

create or replace function seller_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.on_time_rate := 0; new.trust_score := 0;          -- a new storefront can't start out "verified" or "trusted"
    elsif new.verification_status is distinct from old.verification_status or new.on_time_rate is distinct from old.on_time_rate or new.trust_score is distinct from old.trust_score then
      raise exception 'Only TES operations can change verification or trust scores.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists seller_profiles_guard_trg on seller_profiles;
create trigger seller_profiles_guard_trg before insert or update on seller_profiles for each row execute function seller_profiles_guard();

create or replace function agent_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.total_offered := 0; new.total_accepted := 0; new.total_declined := 0; new.total_expired := 0;
      new.total_completed := 0; new.total_failed := 0; new.rating := 5.0; new.last_failure_at := null;
    elsif new.verification_status is distinct from old.verification_status or new.rating is distinct from old.rating or new.last_failure_at is distinct from old.last_failure_at
       or new.total_offered is distinct from old.total_offered or new.total_accepted is distinct from old.total_accepted or new.total_declined is distinct from old.total_declined
       or new.total_expired is distinct from old.total_expired or new.total_completed is distinct from old.total_completed or new.total_failed is distinct from old.total_failed then
      raise exception 'Only TES operations can change verification, rating or delivery history.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists agent_profiles_guard_trg on agent_profiles;
create trigger agent_profiles_guard_trg before insert or update on agent_profiles for each row execute function agent_profiles_guard();

-- With self-verification closed, TES operations review sellers and Transporters here. Admin-only, needs a note, cannot review yourself, audited.
create or replace function admin_list_accounts_for_review() returns table (user_id uuid, kind text, name text, status verification_status, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select a.user_id, 'agent'::text, a.display_name, a.verification_status, a.created_at from agent_profiles a
    union all
    select s.user_id, 'seller'::text, s.business_name, s.verification_status, s.created_at from seller_profiles s
    order by 5 desc limit 1000;
end $$;

create or replace function admin_review_account(p_user uuid, p_kind text, p_status verification_status, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_before verification_status; v_label text;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the decision is required.'; end if;
  if p_user = auth.uid() then raise exception 'You can''t review your own account.'; end if;
  if p_kind = 'agent' then
    select verification_status into v_before from agent_profiles where user_id = p_user for update;
    update agent_profiles set verification_status = p_status where user_id = p_user;
  elsif p_kind = 'seller' then
    select verification_status into v_before from seller_profiles where user_id = p_user for update;
    update seller_profiles set verification_status = p_status where user_id = p_user;
  else raise exception 'kind must be agent or seller.'; end if;
  if not found then raise exception 'Account not found.'; end if;
  v_label := case p_kind when 'agent' then 'transporter' else 'seller' end;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, before_state, after_state)
    values (auth.uid(), 'ACCOUNT_REVIEWED', p_kind || '_profile', p_user, jsonb_build_object('status', v_before),
            jsonb_build_object('status', p_status, 'note', p_note, 'summary', initcap(v_label) || ' account ' || v_before || ' → ' || p_status || ' — ' || p_note));
  insert into notifications(user_id, event_type, title, body) values (p_user, 'order_status_change', 'Your account was reviewed', 'Status: ' || p_status || '. ' || p_note);
end $$;
revoke all on function admin_list_accounts_for_review() from public, anon;
revoke all on function admin_review_account(uuid, text, verification_status, text) from public, anon;
grant execute on function admin_list_accounts_for_review() to authenticated;
grant execute on function admin_review_account(uuid, text, verification_status, text) to authenticated;

-- ==== 0038_payout_bank_codes.sql
-- 0038: what a real bank payout needs on the payout account, with the same "owner can't set trust fields" protection as verification.
--   bank_code      the provider's code for the bank (chosen from the provider's list — a free-text bank name can't be paid)
--   recipient_code the provider's id for "this verified account". SERVER-ONLY: if an owner could set it, they could point their own payout
--                  account at someone else's recipient and redirect a withdrawal.
-- This replaces the earlier provider_recipient_code column / guard from 0033 (same idea, one column, one guard).
alter table payout_profiles add column if not exists bank_code text check (bank_code is null or bank_code ~ '^[0-9A-Za-z]{2,12}$');
alter table payout_profiles add column if not exists recipient_code text;
update payout_profiles set recipient_code = provider_recipient_code where recipient_code is null and provider_recipient_code is not null;

drop trigger if exists payout_provider_field_guard on payout_profiles;
drop function if exists payout_provider_field_guard();
alter table payout_profiles drop column if exists provider_recipient_code;

create or replace function payout_recipient_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then                                   -- an end user (not the service role)
    if tg_op = 'INSERT' then new.recipient_code := null;
    elsif new.recipient_code is distinct from old.recipient_code then raise exception 'recipient_code is set by the server only.' using errcode = 'insufficient_privilege';
    elsif new.bank_code is distinct from old.bank_code or new.account_identifier is distinct from old.account_identifier then
      new.recipient_code := null;                                  -- changing the bank or number invalidates the provider's recipient: it must be re-created
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payout_recipient_guard_trg on payout_profiles;
create trigger payout_recipient_guard_trg before insert or update on payout_profiles for each row execute function payout_recipient_guard();

-- ==== 0039_admin_audit_viewer.sql
-- 0039: let platform admins READ the audit log through functions (regular users must never see it; the table keeps its admin-only policy).
-- Security-definer functions that check is_platform_admin themselves, with keyset pagination so a huge table can't be dumped in one call.
create or replace function admin_list_audit(p_limit int default 50, p_before timestamptz default null, p_action text default null, p_entity text default null)
returns table (id uuid, created_at timestamptz, actor_user_id uuid, actor_name text, action text, entity_type text, entity_id uuid, before_state jsonb, after_state jsonb)
language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select a.id, a.created_at, a.actor_user_id, p.display_name, a.action, a.entity_type, a.entity_id, a.before_state, a.after_state
    from audit_log a left join profiles p on p.id = a.actor_user_id
    where (p_before is null or a.created_at < p_before)
      and (p_action is null or a.action = p_action)
      and (p_entity is null or a.entity_type = p_entity or a.entity_id::text = p_entity)
    order by a.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;

create or replace function admin_audit_actions() returns table (action text, n bigint) language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query select a.action, count(*) from audit_log a group by a.action order by count(*) desc limit 200;
end $$;

revoke all on function admin_list_audit(int, timestamptz, text, text) from public, anon;
revoke all on function admin_audit_actions() from public, anon;
grant execute on function admin_list_audit(int, timestamptz, text, text) to authenticated;
grant execute on function admin_audit_actions() to authenticated;
-- Reading the audit log is itself a sensitive act: leave a trace.
create or replace function admin_audit_note_view() returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  -- At most one entry a minute per admin, so refreshing the page doesn't bury the log in its own views.
  if not exists (select 1 from audit_log where actor_user_id = auth.uid() and action = 'AUDIT_LOG_VIEWED' and created_at > now() - interval '1 minute') then
    insert into audit_log(actor_user_id, action, entity_type, metadata) values (auth.uid(), 'AUDIT_LOG_VIEWED', 'audit_log', '{}');
  end if;
end $$;
revoke all on function admin_audit_note_view() from public, anon; grant execute on function admin_audit_note_view() to authenticated;

-- ==== 0040_sourcing_messages_append_only.sql
-- 0040: what was said on a sourcing request is part of the evidence in a dispute, so messages can be neither edited nor deleted.
-- (Writes already go only through the send-sourcing-message function; this closes the last gap, a buggy or compromised server path.)
create or replace function sourcing_messages_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'sourcing_messages is append-only.' using errcode = 'restrict_violation';
end $$;
drop trigger if exists sourcing_messages_append_only_trg on sourcing_messages;
create trigger sourcing_messages_append_only_trg before update or delete on sourcing_messages for each row execute function sourcing_messages_append_only();

-- ==== 0041_sourcer_default_unverified.sql
-- 0041: a Sourcer who has just registered has not applied for verification yet, so their status is 'unverified' (not 'pending').
-- 'pending' means "applied, waiting for operations", and submit_sourcer_verification only accepts unverified or rejected Sourcers; with the old
-- default a newly registered Sourcer could never submit their application.
alter table sourcer_profiles alter column verification_status set default 'unverified';
-- Anyone already stuck in 'pending' without ever having applied (no application note, no submission time) goes back to 'unverified'.
update sourcer_profiles set verification_status = 'unverified' where verification_status = 'pending' and application_note is null and submitted_at is null;

-- ==== 0042_account_requests.sql
-- 0042: privacy requests. A person can ask for a copy of their data or for their account to be deleted. Deleting an account that has money or
-- transaction history is never automatic (financial records have to be kept), so each request is reviewed and answered by TES operations,
-- with the decision audited and the person notified.
create table if not exists account_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('data_export', 'account_deletion')),
  status text not null default 'open' check (status in ('open', 'in_review', 'completed', 'declined')),
  reason text check (reason is null or char_length(reason) <= 1000),
  resolution_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references profiles(id)
);
create unique index if not exists account_requests_one_open on account_requests(user_id, kind) where status in ('open', 'in_review');
create index if not exists account_requests_status_idx on account_requests(status, created_at);
alter table account_requests enable row level security;
create policy account_requests_own_read on account_requests for select using (user_id = auth.uid());
create policy account_requests_own_insert on account_requests for insert with check (user_id = auth.uid() and status = 'open' and resolution_note is null and resolved_at is null and resolved_by is null);
-- No update/delete policy: only the admin function below changes a request.

create or replace function admin_list_account_requests(p_status text default null, p_limit int default 100, p_offset int default 0)
returns table (id uuid, user_id uuid, user_name text, user_email text, role user_role, kind text, status text, reason text, resolution_note text, created_at timestamptz, resolved_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select r.id, r.user_id, p.display_name, p.email, p.role, r.kind, r.status, r.reason, r.resolution_note, r.created_at, r.resolved_at
    from account_requests r join profiles p on p.id = r.user_id
    where (p_status is null or r.status = p_status)
    order by (r.status in ('open', 'in_review')) desc, r.created_at asc
    limit greatest(1, least(coalesce(p_limit, 100), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

create or replace function admin_resolve_account_request(p_id uuid, p_status text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_req account_requests;
begin
  perform assert_platform_admin();
  if p_status not in ('in_review', 'completed', 'declined') then raise exception 'Status must be in_review, completed or declined.'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'A note for the person is required.'; end if;
  select * into v_req from account_requests where id = p_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if v_req.status in ('completed', 'declined') then raise exception 'This request has already been closed.'; end if;
  if v_req.user_id = auth.uid() then raise exception 'You can''t decide your own request.'; end if;
  update account_requests set status = p_status, resolution_note = trim(p_note),
    resolved_at = case when p_status = 'in_review' then null else now() end, resolved_by = auth.uid() where id = p_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, before_state, after_state)
    values (auth.uid(), 'ACCOUNT_REQUEST_' || upper(p_status), 'account_request', p_id, jsonb_build_object('status', v_req.status),
            jsonb_build_object('status', p_status, 'kind', v_req.kind, 'summary', case v_req.kind when 'data_export' then 'Data export request' else 'Account deletion request' end || ' → ' || p_status || ' — ' || trim(p_note)));
  insert into notifications(user_id, event_type, title, body)
    values (v_req.user_id, 'order_status_change', case v_req.kind when 'data_export' then 'Your data export request' else 'Your account deletion request' end, 'Status: ' || replace(p_status, '_', ' ') || '. ' || trim(p_note));
end $$;
revoke all on function admin_list_account_requests(text, int, int) from public, anon;
revoke all on function admin_resolve_account_request(uuid, text, text) from public, anon;
grant execute on function admin_list_account_requests(text, int, int) to authenticated;
grant execute on function admin_resolve_account_request(uuid, text, text) to authenticated;

-- ==== 0043_admin_reporting.sql
-- 0043: back-office reporting. Every number comes from the live tables (orders, ledger, settlements, withdrawals, sourcing, activity); nothing is
-- estimated or hard-coded. All functions are administrator-only (assert_platform_admin) and read-only. Money is returned in MINOR units per currency
-- and is never added across currencies.
--
-- DEFINITIONS (also shown in the admin screen):
--   Active user      someone who did something meaningful in the window: created or acted on an order, created or acted on a sourcing request,
--                    sent a message (order, deal or sourcing), took a deal action, asked for a withdrawal or wrote a dispute entry.
--                    Merely signing in, loading a page, or any automatic/background event does NOT count.
--   DAU / WAU / MAU  distinct active users in the 1 / 7 / 30 days ending at the end of the selected period.
--   GMV              value (order total) of orders that were funded or went further, created in the period. Not revenue.
--   Platform revenue what TES kept: credits to the platform_revenue account in the period (commission and platform fees), from the ledger.
--   Participant earnings  amounts paid out to a role by settlements in the period (settlement lines), by role.
--   Refunds          ledger entries of type refund in the period.
--   Held in escrow   current balance of all escrow accounts (ledger credits minus debits), by currency.
--   Outstanding payouts  withdrawal requests still requested or processing.

create or replace function _admin_activity(p_from timestamptz, p_to timestamptz) returns table (user_id uuid, at timestamptz)
language sql stable security definer set search_path = public as $$
  select actor_user_id, created_at from order_events where actor_user_id is not null and created_at >= p_from and created_at < p_to
  union all select buyer_id, created_at from orders where created_at >= p_from and created_at < p_to
  union all select client_id, created_at from sourcing_requests where created_at >= p_from and created_at < p_to
  union all select actor_id, created_at from sourcing_events where actor_id is not null and created_at >= p_from and created_at < p_to
  union all select sender_id, created_at from sourcing_messages where created_at >= p_from and created_at < p_to
  union all select sender_user_id, created_at from messages where sender_user_id is not null and created_at >= p_from and created_at < p_to
  union all select actor_user_id, created_at from deal_events where actor_user_id is not null and created_at >= p_from and created_at < p_to
  union all select user_id, requested_at from withdrawal_requests where requested_at >= p_from and requested_at < p_to
  union all select author_id, created_at from dispute_entries where created_at >= p_from and created_at < p_to
$$;
revoke all on function _admin_activity(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function admin_overview(p_from timestamptz, p_to timestamptz) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform assert_platform_admin();
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'Choose a valid period.'; end if;
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'users', jsonb_build_object(
      'registered', (select count(*) from profiles),
      'newInPeriod', (select count(*) from profiles where created_at >= p_from and created_at < p_to),
      'byRole', coalesce((select jsonb_object_agg(role, n) from (select role::text, count(*) n from profiles group by role) x), '{}'),
      'verifiedByRole', jsonb_build_object(
        'seller', (select count(*) from seller_profiles where verification_status = 'verified'),
        'agent', (select count(*) from agent_profiles where verification_status = 'verified'),
        'sourcer', (select count(*) from sourcer_profiles where verification_status = 'verified')),
      'suspended', (select count(*) from seller_profiles where verification_status = 'suspended') + (select count(*) from agent_profiles where verification_status = 'suspended') + (select count(*) from sourcer_profiles where verification_status = 'suspended'),
      'activeInPeriod', (select count(distinct user_id) from _admin_activity(p_from, p_to)),
      'dau', (select count(distinct user_id) from _admin_activity(p_to - interval '1 day', p_to)),
      'wau', (select count(distinct user_id) from _admin_activity(p_to - interval '7 days', p_to)),
      'mau', (select count(distinct user_id) from _admin_activity(p_to - interval '30 days', p_to))),
    'orders', jsonb_build_object(
      'total', (select count(*) from orders where status <> 'DRAFT' and created_at >= p_from and created_at < p_to),
      'completed', (select count(*) from orders where status in ('SETTLED','CLOSED') and created_at >= p_from and created_at < p_to),
      'pending', (select count(*) from orders where status in ('SUBMITTED','APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW') and created_at >= p_from and created_at < p_to),
      'cancelled', (select count(*) from orders where status in ('CANCELLED','REJECTED') and created_at >= p_from and created_at < p_to),
      'disputed', (select count(*) from orders where status = 'DISPUTED' and created_at >= p_from and created_at < p_to),
      'resolvedDisputes', (select count(*) from orders where status = 'RESOLVED' and created_at >= p_from and created_at < p_to),
      'refunded', (select count(*) from orders where status = 'REFUNDED' and created_at >= p_from and created_at < p_to),
      'atRisk', (select count(*) from orders where status = 'AT_RISK'),
      'stalled', (select count(*) from orders where status in ('SUBMITTED','APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK') and updated_at < now() - interval '7 days'),
      'avgDeliveryHours', (select round((avg(extract(epoch from (delivered_at - created_at)) / 3600))::numeric, 1) from orders where delivered_at is not null and created_at >= p_from and created_at < p_to),
      'gmvMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, round(sum(total) * 100)::bigint v from orders where status not in ('DRAFT','SUBMITTED','APPROVED','REJECTED','CANCELLED') and created_at >= p_from and created_at < p_to group by currency) x), '{}'),
      'avgValueMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, round(avg(total) * 100)::bigint v from orders where status not in ('DRAFT','SUBMITTED','APPROVED','REJECTED','CANCELLED') and created_at >= p_from and created_at < p_to group by currency) x), '{}')),
    'sourcing', jsonb_build_object(
      'total', (select count(*) from sourcing_requests where status <> 'DRAFT' and created_at >= p_from and created_at < p_to),
      'open', (select count(*) from sourcing_requests where status in ('SUBMITTED','MATCHING','SOURCER_OFFERED') and created_at >= p_from and created_at < p_to),
      'accepted', (select count(*) from sourcing_requests where sourcer_id is not null and created_at >= p_from and created_at < p_to),
      'completed', (select count(*) from sourcing_requests where status in ('SETTLED','CLOSED') and created_at >= p_from and created_at < p_to),
      'disputed', (select count(*) from sourcing_requests where status = 'DISPUTED')),
    'money', jsonb_build_object(
      'platformRevenueMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(case direction when 'credit' then amount_minor else -amount_minor end) v from financial_ledger where account = 'platform_revenue' and created_at >= p_from and created_at < p_to group by currency) x), '{}'),
      'earningsByRoleMinor', coalesce((select jsonb_object_agg(k, v) from (select l.role || ':' || s.currency k, sum(l.amount_minor) v from settlement_lines l join settlements s on s.id = l.settlement_id where l.role <> 'platform' and s.created_at >= p_from and s.created_at < p_to group by l.role, s.currency) x), '{}'),
      'refundsMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from financial_ledger where entry_type = 'refund' and direction = 'credit' and created_at >= p_from and created_at < p_to group by currency) x), '{}'),
      'heldInEscrowMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(case direction when 'credit' then amount_minor else -amount_minor end) v from financial_ledger where account like 'escrow:%' group by currency) x where v <> 0), '{}'),
      'outstandingPayoutsMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from withdrawal_requests where status in ('requested','processing') group by currency) x), '{}'),
      'paidOutMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from withdrawal_requests where status = 'completed' and completed_at >= p_from and completed_at < p_to group by currency) x), '{}'),
      'buyerSpendMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from financial_ledger where entry_type = 'buyer_funding' and direction = 'credit' and created_at >= p_from and created_at < p_to group by currency) x), '{}')),
    'attention', jsonb_build_object(
      'openAccountRequests', (select count(*) from account_requests where status in ('open','in_review')),
      'accountsAwaitingReview', (select count(*) from seller_profiles where verification_status = 'pending') + (select count(*) from agent_profiles where verification_status = 'pending') + (select count(*) from sourcer_profiles where verification_status = 'pending'),
      'withdrawalsStuck', (select count(*) from withdrawal_requests where status in ('requested','processing') and coalesce(processed_at, requested_at) < now() - interval '1 day'),
      'activeOrderDisputes', (select count(*) from orders where status = 'DISPUTED'),
      'activeSourcingDisputes', (select count(*) from sourcing_requests where status = 'DISPUTED'))
  ) into r;
  return r;
end $$;

-- Time series in long format (bucket, metric, currency, value) so the screen can switch metric without mixing currencies.
-- metrics: registrations | orders | completed_orders | sourcing_requests | active_users | gmv | platform_revenue
create or replace function admin_timeseries(p_from timestamptz, p_to timestamptz, p_bucket text default 'day')
returns table (bucket timestamptz, metric text, currency text, value numeric) language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if p_bucket not in ('day','week','month','quarter','year') then raise exception 'bucket must be day, week, month, quarter or year.'; end if;
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'Choose a valid period.'; end if;
  if (p_to - p_from) > interval '800 days' then raise exception 'Choose a period of at most 800 days.'; end if;
  return query
    select date_trunc(p_bucket, created_at), 'registrations'::text, ''::text, count(*)::numeric from profiles where created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, created_at), 'orders', '', count(*)::numeric from orders where status <> 'DRAFT' and created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, created_at), 'completed_orders', '', count(*)::numeric from orders where status in ('SETTLED','CLOSED') and created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, created_at), 'sourcing_requests', '', count(*)::numeric from sourcing_requests where status <> 'DRAFT' and created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, a.at), 'active_users', '', count(distinct a.user_id)::numeric from _admin_activity(p_from, p_to) a group by 1
    union all select date_trunc(p_bucket, created_at), 'gmv', o.currency, round(sum(total) * 100) from orders o where status not in ('DRAFT','SUBMITTED','APPROVED','REJECTED','CANCELLED') and created_at >= p_from and created_at < p_to group by 1, o.currency
    union all select date_trunc(p_bucket, f.created_at), 'platform_revenue', f.currency, sum(case f.direction when 'credit' then f.amount_minor else -f.amount_minor end)::numeric from financial_ledger f where f.account = 'platform_revenue' and f.created_at >= p_from and f.created_at < p_to group by 1, f.currency
    order by 1, 2;
end $$;

-- Leaderboards. Each row says exactly what it measured: `stats` holds named numbers; amounts are minor units in `currency`.
--   buyer      completed orders and verified spending (ledger-funded orders that completed), requests submitted, conversion, disputes/refunds
--   seller     completed orders and sales value, settled net earnings (settlement lines for the seller), cancellations and disputes
--   sourcer    requests received (assigned), completed, success rate, agreed fees on completed requests (quoted fee), settled payouts
--   agent      deliveries assigned, delivered, success rate, delivery fees on delivered orders, settled earnings, failed deliveries
create or replace function admin_leaderboard(p_role text, p_from timestamptz, p_to timestamptz, p_limit int default 10)
returns table (user_id uuid, name text, currency text, rank_value numeric, rank_metric text, stats jsonb) language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if p_role not in ('buyer','seller','sourcer','agent') then raise exception 'role must be buyer, seller, sourcer or agent.'; end if;
  p_limit := greatest(1, least(coalesce(p_limit, 10), 50));
  if p_role = 'buyer' then
    return query
      select p.id, p.display_name, o.currency, (sum(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100)::numeric, 'completed spending (minor units)'::text,
        jsonb_build_object('completedOrders', count(*) filter (where o.status in ('SETTLED','CLOSED')), 'requestsSubmitted', count(*) filter (where o.status <> 'DRAFT'),
          'conversionPct', round(100.0 * count(*) filter (where o.status in ('SETTLED','CLOSED')) / nullif(count(*) filter (where o.status <> 'DRAFT'), 0), 1),
          'avgOrderMinor', round(avg(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100), 'disputes', count(*) filter (where o.status in ('DISPUTED','RESOLVED')),
          'refunds', count(*) filter (where o.status = 'REFUNDED'), 'lastOrderAt', max(o.created_at))
      from orders o join profiles p on p.id = o.buyer_id where o.created_at >= p_from and o.created_at < p_to
      group by p.id, p.display_name, o.currency having count(*) filter (where o.status in ('SETTLED','CLOSED')) > 0
      order by 4 desc nulls last limit p_limit;
  elsif p_role = 'seller' then
    return query
      select p.id, p.display_name, o.currency, (sum(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100)::numeric, 'completed sales value (minor units)'::text,
        jsonb_build_object('completedOrders', count(*) filter (where o.status in ('SETTLED','CLOSED')), 'avgOrderMinor', round(avg(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100),
          'netEarningsMinor', (select coalesce(sum(l.amount_minor), 0) from settlement_lines l join settlements s on s.id = l.settlement_id where l.role = 'seller' and l.payee_id = p.id and s.currency = o.currency and s.created_at >= p_from and s.created_at < p_to),
          'cancelled', count(*) filter (where o.status in ('CANCELLED','REJECTED')), 'disputes', count(*) filter (where o.status in ('DISPUTED','RESOLVED')),
          'cancellationPct', round(100.0 * count(*) filter (where o.status in ('CANCELLED','REJECTED')) / nullif(count(*) filter (where o.status <> 'DRAFT'), 0), 1), 'lastOrderAt', max(o.created_at))
      from orders o join profiles p on p.id = o.seller_id where o.created_at >= p_from and o.created_at < p_to
      group by p.id, p.display_name, o.currency having count(*) filter (where o.status in ('SETTLED','CLOSED')) > 0
      order by 4 desc nulls last limit p_limit;
  elsif p_role = 'sourcer' then
    return query
      select p.id, p.display_name, r.currency, (coalesce(sum(r.quoted_sourcer_fee_minor) filter (where r.status in ('SETTLED','CLOSED')), 0))::numeric, 'agreed fees on completed requests (minor units)'::text,
        jsonb_build_object('received', count(*), 'completed', count(*) filter (where r.status in ('SETTLED','CLOSED')),
          'successPct', round(100.0 * count(*) filter (where r.status in ('SETTLED','CLOSED')) / nullif(count(*), 0), 1),
          'disputes', count(*) filter (where r.status = 'DISPUTED'),
          'avgCompletionHours', round((avg(extract(epoch from (r.updated_at - r.created_at)) / 3600) filter (where r.status in ('SETTLED','CLOSED')))::numeric, 1),
          'settledPayoutMinor', (select coalesce(sum(l.amount_minor), 0) from settlement_lines l join settlements s on s.id = l.settlement_id where l.role = 'sourcer' and l.payee_id = p.id and s.currency = r.currency and s.created_at >= p_from and s.created_at < p_to))
      from sourcing_requests r join profiles p on p.id = r.sourcer_id where r.created_at >= p_from and r.created_at < p_to
      group by p.id, p.display_name, r.currency having count(*) > 0
      order by 4 desc, 6 desc limit p_limit;
  else
    return query
      select p.id, p.display_name, o.currency, (coalesce(sum(o.delivery_fee) filter (where o.delivered_at is not null), 0) * 100)::numeric, 'delivery fees on delivered orders (minor units)'::text,
        jsonb_build_object('assigned', count(*), 'delivered', count(*) filter (where o.delivered_at is not null),
          'successPct', round(100.0 * count(*) filter (where o.delivered_at is not null) / nullif(count(*), 0), 1),
          'avgDeliveryHours', round((avg(extract(epoch from (o.delivered_at - o.shipped_at)) / 3600) filter (where o.delivered_at is not null and o.shipped_at is not null))::numeric, 1),
          'atRisk', count(*) filter (where o.status = 'AT_RISK'), 'disputes', count(*) filter (where o.status in ('DISPUTED','RESOLVED')),
          'rating', (select ap.rating from agent_profiles ap where ap.user_id = p.id),
          'settledEarningsMinor', (select coalesce(sum(l.amount_minor), 0) from settlement_lines l join settlements s on s.id = l.settlement_id where l.role = 'delivery_agent' and l.payee_id = p.id and s.currency = o.currency and s.created_at >= p_from and s.created_at < p_to))
      from orders o join profiles p on p.id = o.agent_id where o.created_at >= p_from and o.created_at < p_to
      group by p.id, p.display_name, o.currency having count(*) > 0
      order by 4 desc, 6 desc limit p_limit;
  end if;
end $$;

-- Most active users (by the activity definition above), optionally for one role.
create or replace function admin_most_active(p_from timestamptz, p_to timestamptz, p_role text default null, p_limit int default 10)
returns table (user_id uuid, name text, role user_role, actions bigint, last_active timestamptz, is_new boolean) language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select p.id, p.display_name, p.role, count(*), max(a.at), p.created_at >= p_from
    from _admin_activity(p_from, p_to) a join profiles p on p.id = a.user_id
    where p_role is null or p.role::text = p_role
    group by p.id, p.display_name, p.role, p.created_at order by 4 desc, 1 limit greatest(1, least(coalesce(p_limit, 10), 50));
end $$;

-- Operational lists (paginated server-side). Orders: every order with its parties, money and age; filters are all optional.
create or replace function admin_list_orders(p_status text default null, p_search text default null, p_from timestamptz default null, p_to timestamptz default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, status text, item_summary text, currency text, total_minor bigint, buyer_id uuid, buyer_name text, seller_id uuid, seller_name text, transporter_id uuid, transporter_name text, created_at timestamptz, updated_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select o.id, o.status::text, o.item_summary, o.currency, round(o.total * 100)::bigint, o.buyer_id, b.display_name, o.seller_id, s.display_name, o.agent_id, t.display_name, o.created_at, o.updated_at, count(*) over ()
    from orders o join profiles b on b.id = o.buyer_id join profiles s on s.id = o.seller_id left join profiles t on t.id = o.agent_id
    where (p_status is null or o.status::text = p_status)
      and (p_from is null or o.created_at >= p_from) and (p_to is null or o.created_at < p_to)
      and (p_search is null or p_search = '' or o.id::text = p_search or o.item_summary ilike '%' || p_search || '%' or b.display_name ilike '%' || p_search || '%' or s.display_name ilike '%' || p_search || '%' or t.display_name ilike '%' || p_search || '%')
    order by o.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

create or replace function admin_list_sourcing(p_status text default null, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, status text, product_type text, category text, currency text, budget_minor bigint, client_id uuid, client_name text, sourcer_id uuid, sourcer_name text, created_at timestamptz, updated_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select r.id, r.status, r.product_type, r.category, r.currency, coalesce(r.max_budget_minor, r.budget_minor), r.client_id, c.display_name, r.sourcer_id, s.display_name, r.created_at, r.updated_at, count(*) over ()
    from sourcing_requests r join profiles c on c.id = r.client_id left join profiles s on s.id = r.sourcer_id
    where (p_status is null or r.status = p_status)
      and (p_search is null or p_search = '' or r.id::text = p_search or r.product_type ilike '%' || p_search || '%' or c.display_name ilike '%' || p_search || '%' or s.display_name ilike '%' || p_search || '%')
    order by r.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

create or replace function admin_list_withdrawals(p_status text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, user_id uuid, user_name text, amount_minor bigint, currency text, status text, provider_ref text, failure_reason text, requested_at timestamptz, processed_at timestamptz, completed_at timestamptz, stuck boolean, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select w.id, w.user_id, p.display_name, w.amount_minor, w.currency, w.status, w.provider_ref, w.failure_reason, w.requested_at, w.processed_at, w.completed_at,
           (w.status in ('requested','processing') and coalesce(w.processed_at, w.requested_at) < now() - interval '1 day'), count(*) over ()
    from withdrawal_requests w join profiles p on p.id = w.user_id
    where p_status is null or w.status = p_status
    order by (w.status in ('requested','processing')) desc, w.requested_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

-- Accounts: everyone, with role, verification and activity, for search and review.
create or replace function admin_list_users(p_role text default null, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, name text, email text, role user_role, verification text, is_admin boolean, created_at timestamptz, orders_count bigint, last_active timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select p.id, p.display_name, p.email, p.role,
           coalesce((select verification_status::text from seller_profiles where user_id = p.id), (select verification_status::text from agent_profiles where user_id = p.id), (select verification_status::text from sourcer_profiles where user_id = p.id), p.verification_status::text),
           p.is_platform_admin, p.created_at,
           (select count(*) from orders o where o.buyer_id = p.id or o.seller_id = p.id or o.agent_id = p.id),
           (select max(a.at) from _admin_activity(now() - interval '90 days', now() + interval '1 minute') a where a.user_id = p.id),
           count(*) over ()
    from profiles p
    where (p_role is null or p.role::text = p_role)
      and (p_search is null or p_search = '' or p.display_name ilike '%' || p_search || '%' or p.email ilike '%' || p_search || '%' or p.id::text = p_search)
    order by p.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

revoke all on function admin_overview(timestamptz, timestamptz), admin_timeseries(timestamptz, timestamptz, text), admin_leaderboard(text, timestamptz, timestamptz, int),
  admin_most_active(timestamptz, timestamptz, text, int), admin_list_orders(text, text, timestamptz, timestamptz, int, int), admin_list_sourcing(text, text, int, int),
  admin_list_withdrawals(text, int, int), admin_list_users(text, text, int, int) from public, anon;
grant execute on function admin_overview(timestamptz, timestamptz), admin_timeseries(timestamptz, timestamptz, text), admin_leaderboard(text, timestamptz, timestamptz, int),
  admin_most_active(timestamptz, timestamptz, text, int), admin_list_orders(text, text, timestamptz, timestamptz, int, int), admin_list_sourcing(text, text, int, int),
  admin_list_withdrawals(text, int, int), admin_list_users(text, text, int, int) to authenticated;

-- ==== 0044_staff_permissions_and_access_log.sql
-- 0044: named staff roles (least privilege + separation of duties), a protected log of access to sensitive records,
-- transaction-party lookup that works for every kind of transaction, and versioned adjudication terms.

-- ---- Staff roles -----------------------------------------------------------------------------------------------
-- A platform administrator can grant roles to OTHER people. Nobody can grant themselves a role, and holding a role in one
-- area gives no authority in another (e.g. a mediator cannot execute payments, a finance operator cannot rewrite a decision).
create table if not exists staff_members (
  user_id uuid primary key references profiles(id) on delete cascade,
  roles text[] not null default '{}',
  active boolean not null default true,
  granted_by uuid references profiles(id),
  granted_at timestamptz not null default now(),
  note text,
  check (roles <@ array['support_agent','support_lead','dispute_mediator','finance_operator','verification_reviewer','jury_coordinator','logistics_operator'])
);
alter table staff_members enable row level security;
create policy staff_members_read_own on staff_members for select using (user_id = auth.uid());
create policy staff_members_read_admin on staff_members for select using (caller_is_platform_admin());
-- No write policies: grants go through admin_set_staff_roles().

create or replace function staff_has_role(p_role text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select active and p_role = any(roles) from staff_members where user_id = auth.uid()), false)
$$;
create or replace function staff_has_any_role(p_roles text[]) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select active and roles && p_roles from staff_members where user_id = auth.uid()), false)
$$;
create or replace function assert_staff(p_roles text[]) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not staff_has_any_role(p_roles) then
    raise exception 'This action needs one of these staff roles: %.', array_to_string(p_roles, ', ') using errcode = 'insufficient_privilege';
  end if;
end $$;

create or replace function admin_set_staff_roles(p_user uuid, p_roles text[], p_active boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform assert_platform_admin();
  if p_user = auth.uid() then raise exception 'You can''t change your own staff roles.' using errcode = 'insufficient_privilege'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'Person not found.'; end if;
  select to_jsonb(s) into v_before from staff_members s where user_id = p_user;
  insert into staff_members (user_id, roles, active, granted_by, note) values (p_user, coalesce(p_roles, '{}'), p_active, auth.uid(), p_note)
  on conflict (user_id) do update set roles = excluded.roles, active = excluded.active, granted_by = auth.uid(), granted_at = now(), note = excluded.note;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, before_state, after_state, metadata)
  values (auth.uid(), 'STAFF_ROLES_SET', 'staff_member', p_user, v_before, jsonb_build_object('roles', p_roles, 'active', p_active), jsonb_build_object('note', p_note));
end $$;

create or replace function admin_list_staff() returns table (user_id uuid, name text, email text, roles text[], active boolean, granted_at timestamptz, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query select s.user_id, p.display_name, p.email, s.roles, s.active, s.granted_at, s.note from staff_members s join profiles p on p.id = s.user_id order by p.display_name;
end $$;

create or replace function my_staff_roles() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((select case when active then roles else '{}' end from staff_members where user_id = auth.uid()), '{}')
$$;

-- ---- Protected log of access to sensitive records --------------------------------------------------------------
create table if not exists sensitive_access_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references profiles(id),
  action text not null check (action in ('view_chat','view_evidence','view_identity','export','view_location','view_case_bundle')),
  subject_type text not null,
  subject_id uuid,
  dispute_id uuid,
  purpose text not null check (char_length(trim(purpose)) >= 3),
  created_at timestamptz not null default now()
);
create index if not exists sensitive_access_actor_idx on sensitive_access_log(actor_id, created_at desc);
create index if not exists sensitive_access_subject_idx on sensitive_access_log(subject_type, subject_id);
create trigger sensitive_access_append_only before update or delete on sensitive_access_log for each row execute function block_ledger_mutation();
alter table sensitive_access_log enable row level security;
create policy sensitive_access_admin_read on sensitive_access_log for select using (caller_is_platform_admin());
-- Writers: log_sensitive_access() only.
create or replace function log_sensitive_access(p_action text, p_subject_type text, p_subject_id uuid, p_dispute uuid, p_purpose text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into sensitive_access_log (actor_id, action, subject_type, subject_id, dispute_id, purpose) values (auth.uid(), p_action, p_subject_type, p_subject_id, p_dispute, p_purpose);
end $$;
revoke all on function log_sensitive_access(text, text, uuid, uuid, text) from public, anon, authenticated;

-- ---- Notifications helper (server side only) -------------------------------------------------------------------
create or replace function _notify(p_user uuid, p_event text, p_title text, p_body text) returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, event_type, title, body) select p_user, p_event, p_title, p_body where p_user is not null
$$;
revoke all on function _notify(uuid, text, text, text) from public, anon, authenticated;

-- ---- Who takes part in a transaction ---------------------------------------------------------------------------
-- One lookup for every kind of transaction, so support, disputes, jury and reporting do not assume a fixed set of roles.
-- Roles are transaction-specific names; 'transporter' is the person stored as agent_id on an order.
create or replace function transaction_party_list(p_type text, p_id uuid) returns table (user_id uuid, party_role text)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_type = 'order' then
    return query select o.buyer_id, 'buyer'::text from orders o where o.id = p_id
      union all select o.seller_id, 'seller' from orders o where o.id = p_id
      union all select o.agent_id, 'transporter' from orders o where o.id = p_id and o.agent_id is not null;
  elsif p_type = 'sourcing_request' then
    return query select r.client_id, 'client'::text from sourcing_requests r where r.id = p_id
      union all select r.sourcer_id, 'sourcer' from sourcing_requests r where r.id = p_id and r.sourcer_id is not null;
  else
    raise exception 'Unknown transaction type %.', p_type;
  end if;
end $$;
revoke all on function transaction_party_list(text, uuid) from public, anon, authenticated;

create or replace function is_transaction_party(p_type text, p_id uuid, p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from transaction_party_list(p_type, p_id) t where t.user_id = p_user)
$$;
revoke all on function is_transaction_party(text, uuid, uuid) from public, anon, authenticated;

-- ---- Adjudication terms (what people agree to before a jury can bind them) -------------------------------------
create table if not exists adjudication_terms (
  version int primary key,
  title text not null,
  body text not null,
  scope text not null,
  published_at timestamptz not null default now(),
  is_current boolean not null default false
);
create unique index if not exists adjudication_terms_one_current on adjudication_terms(is_current) where is_current;
alter table adjudication_terms enable row level security;
create policy adjudication_terms_read on adjudication_terms for select using (true);
create trigger adjudication_terms_append_only before update or delete on adjudication_terms for each row execute function block_ledger_mutation();

create table if not exists adjudication_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  version int not null references adjudication_terms(version),
  context text not null default 'account',
  accepted_at timestamptz not null default now(),
  unique (user_id, version)
);
alter table adjudication_acceptances enable row level security;
create policy adjudication_acceptances_own on adjudication_acceptances for select using (user_id = auth.uid());
create trigger adjudication_acceptances_append_only before update or delete on adjudication_acceptances for each row execute function block_ledger_mutation();

create or replace function accept_adjudication_terms(p_version int, p_context text default 'account') returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from adjudication_terms where version = p_version and is_current) then raise exception 'That version of the terms is not the current one.'; end if;
  insert into adjudication_acceptances (user_id, version, context) values (auth.uid(), p_version, coalesce(p_context, 'account')) on conflict do nothing;
end $$;
grant execute on function accept_adjudication_terms(int, text) to authenticated;

create or replace function has_accepted_current_adjudication_terms(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from adjudication_acceptances a join adjudication_terms t on t.version = a.version and t.is_current where a.user_id = p_user)
$$;
revoke all on function has_accepted_current_adjudication_terms(uuid) from public, anon, authenticated;

-- The wording below is a working draft that describes the mechanism. It has NOT been reviewed by a lawyer and must be replaced
-- (and the version bumped) before the jury can be described to users as binding.
insert into adjudication_terms (version, title, body, scope, is_current) values (1, 'Dispute resolution and community adjudication (draft)',
 'If a transaction dispute cannot be settled with a TES mediator, a panel of eligible community members may be asked to decide it. Before a case goes to a panel you will see the evidence bundle, the rules, and the options on the ballot. A panel decision applies to the contractual outcome of that transaction inside TES (for example how held funds are shared). It does not override the law, a court order or a payment provider''s rules, and it does not remove rights that cannot legally be waived.',
 'Applies to funds and obligations held or coordinated by TES for the transaction in dispute.', true)
on conflict do nothing;

-- ==== 0045_support_center.sql
-- 0045: support center. Anyone signed in can contact support about anything; staff see tickets, not unrelated private data.
-- All writes go through the functions below (they check who is calling, keep internal notes apart from replies, and log every change).

create sequence if not exists support_ticket_seq;

create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('TES-S-' || lpad(nextval('support_ticket_seq')::text, 6, '0')),
  user_id uuid not null references profiles(id) on delete cascade,
  category text not null check (category in ('account_access','registration_verification','deposit_payment','withdrawal_payout','sourcing_request','seller_issue','transporter_issue','delivery_incident','fraud_suspicious','technical','privacy','general','transaction_dispute')),
  subcategory text check (subcategory is null or char_length(subcategory) <= 80),
  subject text not null check (char_length(trim(subject)) between 3 and 140),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','assigned','awaiting_user','under_investigation','escalated','resolved','closed')),
  assigned_to uuid references profiles(id),
  related_type text check (related_type in ('order','sourcing_request','shipment','dispute','withdrawal','deposit')),
  related_id uuid,
  first_response_at timestamptz,
  sla_due_at timestamptz not null,
  escalated_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  reopened_count int not null default 0,
  resolution_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user_idx on support_tickets(user_id, created_at desc);
create index if not exists support_tickets_queue_idx on support_tickets(status, priority, sla_due_at);
create index if not exists support_tickets_assignee_idx on support_tickets(assigned_to, status);

create table if not exists support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  author_id uuid references profiles(id),
  author_kind text not null check (author_kind in ('user','staff','system')),
  visibility text not null default 'public' check (visibility in ('public','internal')),
  body text not null check (char_length(trim(body)) between 1 and 4000),
  attachments jsonb not null default '[]',
  created_at timestamptz not null default now(),
  check (author_kind <> 'user' or visibility = 'public')
);
create index if not exists support_ticket_messages_idx on support_ticket_messages(ticket_id, created_at);

create table if not exists support_ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  actor_id uuid references profiles(id),
  kind text not null,
  from_status text, to_status text,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists support_ticket_events_idx on support_ticket_events(ticket_id, created_at);

create trigger support_ticket_messages_append_only before update or delete on support_ticket_messages for each row execute function block_ledger_mutation();
create trigger support_ticket_events_append_only before update or delete on support_ticket_events for each row execute function block_ledger_mutation();

alter table support_tickets enable row level security;
alter table support_ticket_messages enable row level security;
alter table support_ticket_events enable row level security;

create or replace function _is_support_staff() returns boolean language sql stable security definer set search_path = public as $$
  select staff_has_any_role(array['support_agent','support_lead'])
$$;
revoke all on function _is_support_staff() from public, anon;
grant execute on function _is_support_staff() to authenticated;

create policy support_tickets_owner on support_tickets for select using (user_id = auth.uid());
create policy support_tickets_staff on support_tickets for select using (_is_support_staff());
-- A person sees their own conversation, minus internal notes. Staff see everything on the tickets they can see.
create policy support_messages_owner on support_ticket_messages for select using (visibility = 'public' and exists (select 1 from support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));
create policy support_messages_staff on support_ticket_messages for select using (_is_support_staff());
create policy support_events_owner on support_ticket_events for select using (exists (select 1 from support_tickets t where t.id = ticket_id and t.user_id = auth.uid()) and kind in ('opened','status','reopened','resolved','assigned'));
create policy support_events_staff on support_ticket_events for select using (_is_support_staff());

-- ---- Rules --------------------------------------------------------------------------------------------------------
create or replace function support_priority_for(p_category text) returns text language sql immutable as $$
  select case p_category when 'fraud_suspicious' then 'high' when 'delivery_incident' then 'high' when 'withdrawal_payout' then 'high' when 'account_access' then 'high' when 'general' then 'low' else 'normal' end
$$;
create or replace function support_sla_hours(p_priority text) returns int language sql immutable as $$
  select case p_priority when 'urgent' then 2 when 'high' then 8 when 'normal' then 24 else 72 end
$$;
-- Allowed status moves. Users may only move their own ticket from resolved back to open (and only for 7 days); closed is final.
create or replace function support_transition_allowed(p_from text, p_to text) returns boolean language sql immutable as $$
  select (p_from, p_to) in (
    ('open','assigned'),('open','under_investigation'),('open','awaiting_user'),('open','escalated'),('open','resolved'),
    ('assigned','under_investigation'),('assigned','awaiting_user'),('assigned','escalated'),('assigned','resolved'),('assigned','open'),
    ('under_investigation','awaiting_user'),('under_investigation','escalated'),('under_investigation','resolved'),('under_investigation','assigned'),
    ('awaiting_user','open'),('awaiting_user','under_investigation'),('awaiting_user','resolved'),('awaiting_user','escalated'),
    ('escalated','under_investigation'),('escalated','assigned'),('escalated','resolved'),
    ('resolved','open'),('resolved','closed'))
$$;

-- ---- Commands -----------------------------------------------------------------------------------------------------
create or replace function support_open_ticket(p_category text, p_subcategory text, p_subject text, p_body text, p_related_type text default null, p_related_id uuid default null, p_attachments jsonb default '[]')
returns support_tickets language plpgsql security definer set search_path = public as $$
declare v_t support_tickets; v_prio text; v_open int;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Describe the problem so we can help.'; end if;
  select count(*) into v_open from support_tickets where user_id = auth.uid() and status not in ('resolved','closed');
  if v_open >= 10 then raise exception 'You already have 10 open cases. Please wait for a reply or add to an existing case.' using errcode = 'check_violation'; end if;
  if p_related_id is not null and p_related_type in ('order','sourcing_request') and not is_transaction_party(p_related_type, p_related_id, auth.uid()) then
    raise exception 'You can only link a case to a transaction you take part in.' using errcode = 'insufficient_privilege';
  end if;
  v_prio := support_priority_for(p_category);
  insert into support_tickets (user_id, category, subcategory, subject, priority, related_type, related_id, sla_due_at)
  values (auth.uid(), p_category, p_subcategory, p_subject, v_prio, p_related_type, p_related_id, now() + make_interval(hours => support_sla_hours(v_prio)))
  returning * into v_t;
  insert into support_ticket_messages (ticket_id, author_id, author_kind, body, attachments) values (v_t.id, auth.uid(), 'user', p_body, coalesce(p_attachments, '[]'));
  insert into support_ticket_events (ticket_id, actor_id, kind, to_status) values (v_t.id, auth.uid(), 'opened', 'open');
  return v_t;
end $$;
grant execute on function support_open_ticket(text, text, text, text, text, uuid, jsonb) to authenticated;

create or replace function support_post_message(p_ticket uuid, p_body text, p_internal boolean default false, p_attachments jsonb default '[]')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_t support_tickets; v_staff boolean := _is_support_staff(); v_id uuid;
begin
  select * into v_t from support_tickets where id = p_ticket for update;
  if not found or (v_t.user_id <> auth.uid() and not v_staff) then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if v_t.status = 'closed' then raise exception 'This case is closed. Open a new case and mention % if you still need help.', v_t.ref using errcode = 'check_violation'; end if;
  if p_internal and not v_staff then raise exception 'Only staff can write internal notes.' using errcode = 'insufficient_privilege'; end if;
  insert into support_ticket_messages (ticket_id, author_id, author_kind, visibility, body, attachments)
  values (p_ticket, auth.uid(), case when v_t.user_id = auth.uid() then 'user' else 'staff' end, case when p_internal then 'internal' else 'public' end, p_body, coalesce(p_attachments, '[]'))
  returning id into v_id;
  if v_t.user_id = auth.uid() then
    if v_t.status = 'awaiting_user' then
      update support_tickets set status = case when assigned_to is null then 'open' else 'assigned' end, updated_at = now() where id = p_ticket;
      insert into support_ticket_events (ticket_id, actor_id, kind, from_status, to_status) values (p_ticket, auth.uid(), 'status', 'awaiting_user', case when v_t.assigned_to is null then 'open' else 'assigned' end);
    elsif v_t.status = 'resolved' then
      raise exception 'This case is resolved. Reopen it if the problem is not fixed.' using errcode = 'check_violation';
    else update support_tickets set updated_at = now() where id = p_ticket; end if;
  elsif not p_internal then
    update support_tickets set first_response_at = coalesce(first_response_at, now()), updated_at = now() where id = p_ticket;
    perform _notify(v_t.user_id, 'support_reply', 'New reply on ' || v_t.ref, 'Support replied to your case: ' || v_t.subject);
  end if;
  return v_id;
end $$;
grant execute on function support_post_message(uuid, text, boolean, jsonb) to authenticated;

create or replace function support_assign(p_ticket uuid, p_assignee uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_t support_tickets;
begin
  perform assert_staff(array['support_agent','support_lead']);
  select * into v_t from support_tickets where id = p_ticket for update;
  if not found then raise exception 'Case not found.'; end if;
  -- Agents may take a case for themselves; handing one to someone else needs a lead.
  if p_assignee is distinct from auth.uid() and not staff_has_role('support_lead') then raise exception 'Only a support lead can assign a case to someone else.' using errcode = 'insufficient_privilege'; end if;
  if p_assignee is not null and not exists (select 1 from staff_members where user_id = p_assignee and active and roles && array['support_agent','support_lead']) then raise exception 'That person is not support staff.'; end if;
  update support_tickets set assigned_to = p_assignee, status = case when p_assignee is not null and status = 'open' then 'assigned' else status end, updated_at = now() where id = p_ticket;
  insert into support_ticket_events (ticket_id, actor_id, kind, from_status, to_status, detail) values (p_ticket, auth.uid(), 'assigned', v_t.status, case when p_assignee is not null and v_t.status = 'open' then 'assigned' else v_t.status end, jsonb_build_object('assignee', p_assignee));
end $$;
grant execute on function support_assign(uuid, uuid) to authenticated;

create or replace function support_set_status(p_ticket uuid, p_status text, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare v_t support_tickets; v_staff boolean := _is_support_staff();
begin
  select * into v_t from support_tickets where id = p_ticket for update;
  if not found or (v_t.user_id <> auth.uid() and not v_staff) then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if p_status = 'closed' and not v_staff then raise exception 'Only support can close a case.' using errcode = 'insufficient_privilege'; end if;
  if not support_transition_allowed(v_t.status, p_status) then raise exception 'A % case can''t move to %.', v_t.status, p_status using errcode = 'check_violation'; end if;
  if not v_staff then
    -- The owner can only reopen a resolved case, within 7 days.
    if not (v_t.status = 'resolved' and p_status = 'open') then raise exception 'Only support can change this.' using errcode = 'insufficient_privilege'; end if;
    if v_t.resolved_at < now() - interval '7 days' then raise exception 'This case was resolved more than 7 days ago. Please open a new case.' using errcode = 'check_violation'; end if;
  end if;
  if p_status in ('escalated','resolved') and coalesce(trim(p_note), '') = '' then raise exception 'A note is required to %.', case p_status when 'resolved' then 'resolve a case' else 'escalate a case' end; end if;
  if p_status = 'closed' and not v_staff then raise exception 'Only support can close a case.' using errcode = 'insufficient_privilege'; end if;
  update support_tickets set status = p_status, updated_at = now(),
    resolved_at = case when p_status = 'resolved' then now() when p_status = 'open' then null else resolved_at end,
    closed_at = case when p_status = 'closed' then now() else closed_at end,
    escalated_at = case when p_status = 'escalated' then now() else escalated_at end,
    resolution_summary = case when p_status = 'resolved' then p_note else resolution_summary end,
    reopened_count = reopened_count + case when v_t.status = 'resolved' and p_status = 'open' then 1 else 0 end,
    sla_due_at = case when v_t.status = 'resolved' and p_status = 'open' then now() + make_interval(hours => support_sla_hours(priority)) else sla_due_at end
   where id = p_ticket;
  insert into support_ticket_events (ticket_id, actor_id, kind, from_status, to_status, detail)
  values (p_ticket, auth.uid(), case when v_t.status = 'resolved' and p_status = 'open' then 'reopened' when p_status = 'resolved' then 'resolved' else 'status' end, v_t.status, p_status, jsonb_build_object('note', p_note));
  if v_staff and v_t.user_id <> auth.uid() and p_status in ('awaiting_user','resolved','closed') then
    perform _notify(v_t.user_id, 'support_status', v_t.ref || ' is now ' || replace(p_status, '_', ' '), v_t.subject);
  end if;
end $$;
grant execute on function support_set_status(uuid, text, text) to authenticated;

create or replace function support_set_priority(p_ticket uuid, p_priority text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_old text;
begin
  perform assert_staff(array['support_agent','support_lead']);
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  select priority into v_old from support_tickets where id = p_ticket for update;
  if not found then raise exception 'Case not found.'; end if;
  update support_tickets set priority = p_priority, sla_due_at = created_at + make_interval(hours => support_sla_hours(p_priority)), updated_at = now() where id = p_ticket;
  insert into support_ticket_events (ticket_id, actor_id, kind, detail) values (p_ticket, auth.uid(), 'priority', jsonb_build_object('from', v_old, 'to', p_priority, 'note', p_note));
end $$;
grant execute on function support_set_priority(uuid, text, text) to authenticated;

-- ---- Queues and metrics for staff -----------------------------------------------------------------------------------
create or replace function support_list_queue(p_view text default 'unassigned', p_limit int default 50, p_offset int default 0)
returns table (id uuid, ref text, subject text, category text, priority text, status text, assigned_to uuid, assignee_name text, user_name text, sla_due_at timestamptz, overdue boolean, created_at timestamptz, updated_at timestamptz, reopened_count int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['support_agent','support_lead']);
  return query
    select t.id, t.ref, t.subject, t.category, t.priority, t.status, t.assigned_to, a.display_name, u.display_name, t.sla_due_at,
           (t.sla_due_at < now() and t.status not in ('resolved','closed')), t.created_at, t.updated_at, t.reopened_count
      from support_tickets t join profiles u on u.id = t.user_id left join profiles a on a.id = t.assigned_to
     where case p_view
        when 'unassigned' then t.assigned_to is null and t.status not in ('resolved','closed')
        when 'mine' then t.assigned_to = auth.uid() and t.status not in ('resolved','closed')
        when 'awaiting_user' then t.status = 'awaiting_user'
        when 'escalated' then t.status = 'escalated'
        when 'overdue' then t.sla_due_at < now() and t.status not in ('resolved','closed')
        when 'resolved' then t.status in ('resolved','closed')
        else true end
     order by case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.sla_due_at
     limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
grant execute on function support_list_queue(text, int, int) to authenticated;

create or replace function support_metrics(p_from timestamptz default now() - interval '30 days', p_to timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform assert_staff(array['support_agent','support_lead']);
  select jsonb_build_object(
    'opened', count(*) filter (where created_at between p_from and p_to),
    'backlog', count(*) filter (where status not in ('resolved','closed')),
    'overdue', count(*) filter (where status not in ('resolved','closed') and sla_due_at < now()),
    'median_first_response_minutes', (select round((percentile_cont(0.5) within group (order by extract(epoch from first_response_at - created_at) / 60))::numeric, 1) from support_tickets where first_response_at is not null and created_at between p_from and p_to),
    'median_resolution_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from resolved_at - created_at) / 3600))::numeric, 1) from support_tickets where resolved_at is not null and created_at between p_from and p_to),
    'reopened', count(*) filter (where reopened_count > 0 and created_at between p_from and p_to),
    'escalated', count(*) filter (where escalated_at is not null and created_at between p_from and p_to),
    'escalation_rate_pct', case when count(*) filter (where created_at between p_from and p_to) = 0 then 0 else round(100.0 * count(*) filter (where escalated_at is not null and created_at between p_from and p_to) / count(*) filter (where created_at between p_from and p_to), 1) end
  ) into r from support_tickets;
  return r;
end $$;
grant execute on function support_metrics(timestamptz, timestamptz) to authenticated;

do $$ declare t text; begin
  foreach t in array array['support_tickets','support_ticket_messages'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

-- ==== 0046_dispute_resolution.sql
-- 0046: formal dispute resolution. Case record + evidence + information requests + mediator-controlled chat restriction +
-- versioned resolution proposals that every required party must accept + execution tasks that finance staff approve.
-- Principles enforced here: history is append-only (hash-chained), nobody's silence counts as consent, a rejected proposal never moves
-- money, and no staff role can both decide and pay.

create sequence if not exists dispute_seq;

create table if not exists dispute_settings (
  id boolean primary key default true check (id),
  auto_escalate_on_reject boolean not null default true,
  proposal_response_hours int not null default 72 check (proposal_response_hours between 1 and 720),
  info_request_hours int not null default 48 check (info_request_hours between 1 and 720),
  restriction_review_hours int not null default 48 check (restriction_review_hours between 1 and 720),
  high_value_minor bigint not null default 5000000 check (high_value_minor > 0)   -- execution at or above this needs a second finance approver
);
insert into dispute_settings default values on conflict do nothing;
alter table dispute_settings enable row level security;
create policy dispute_settings_read on dispute_settings for select using (auth.uid() is not null);

create table if not exists disputes (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('TES-D-' || lpad(nextval('dispute_seq')::text, 6, '0')),
  subject_type text not null check (subject_type in ('order','sourcing_request')),
  subject_id uuid not null,
  opened_by uuid not null references profiles(id),
  category text not null check (category in ('not_delivered','not_as_described','damaged_or_short','quality','payment','price_or_fee','sourcing_conduct','transporter_conduct','communication','suspected_fraud','other')),
  description text not null check (char_length(trim(description)) between 10 and 4000),
  requested_outcome text not null check (char_length(trim(requested_outcome)) between 3 and 1000),
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  urgency text not null default 'normal' check (urgency in ('normal','high')),
  safety_or_fraud_concern boolean not null default false,
  hold_applied boolean not null default false,
  status text not null default 'opened' check (status in ('opened','investigating','proposal_out','accepted','executing','escalated','jury_voting','decided','appealed','resolved','withdrawn','closed')),
  mediator_id uuid references profiles(id),
  ticket_id uuid references support_tickets(id),
  outcome_kind text check (outcome_kind in ('mediated','jury','external','no_action')),
  resolution_summary text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists disputes_one_open_per_subject on disputes(subject_type, subject_id) where status not in ('resolved','withdrawn','closed');
create index if not exists disputes_status_idx on disputes(status, created_at);
create index if not exists disputes_mediator_idx on disputes(mediator_id, status);

create table if not exists dispute_participants (
  dispute_id uuid not null references disputes(id) on delete cascade,
  user_id uuid not null references profiles(id),
  party_role text not null,
  primary key (dispute_id, user_id)
);
create index if not exists dispute_participants_user_idx on dispute_participants(user_id);

-- History: append-only and hash-chained, so a missing or edited row is detectable.
create table if not exists dispute_events (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  seq bigint not null,
  actor_id uuid references profiles(id),
  kind text not null,
  detail jsonb not null default '{}',
  prev_hash text,
  hash text not null,
  created_at timestamptz not null default now(),
  unique (dispute_id, seq)
);
create or replace function dispute_events_chain() returns trigger language plpgsql as $$
declare v_prev text; v_seq bigint;
begin
  perform pg_advisory_xact_lock(hashtext('dispute_events:' || new.dispute_id::text));
  select hash, seq into v_prev, v_seq from dispute_events where dispute_id = new.dispute_id order by seq desc limit 1;
  new.seq := coalesce(v_seq, 0) + 1;
  new.prev_hash := v_prev;
  new.created_at := coalesce(new.created_at, now());
  new.hash := encode(sha256(convert_to(coalesce(v_prev, '') || '|' || new.dispute_id::text || '|' || new.seq::text || '|' || new.kind || '|' || coalesce(new.actor_id::text, '') || '|' || new.detail::text || '|' || new.created_at::text, 'UTF8')), 'hex');
  return new;
end $$;
create trigger dispute_events_chain_trg before insert on dispute_events for each row execute function dispute_events_chain();
create trigger dispute_events_append_only before update or delete on dispute_events for each row execute function block_ledger_mutation();

-- Evidence: what each thing IS is recorded and cannot be changed afterwards.
create table if not exists dispute_evidence (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  kind text not null check (kind in ('original','statement','provider','mediator_note')),
  author_id uuid references profiles(id),
  body text not null default '' check (char_length(body) <= 4000),
  attachments jsonb not null default '[]',
  source_ref text,
  created_at timestamptz not null default now()
);
create index if not exists dispute_evidence_idx on dispute_evidence(dispute_id, created_at);
create trigger dispute_evidence_append_only before update or delete on dispute_evidence for each row execute function block_ledger_mutation();

-- The curated bundle a jury (or external reviewer) may see. Chosen by the mediator; never "everything".
create table if not exists dispute_bundle_items (
  dispute_id uuid not null references disputes(id) on delete cascade,
  evidence_id uuid not null references dispute_evidence(id),
  added_by uuid not null references profiles(id),
  added_at timestamptz not null default now(),
  primary key (dispute_id, evidence_id)
);

create table if not exists dispute_info_requests (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  asked_of uuid not null references profiles(id),
  kind text not null check (kind in ('statement','evidence','clarification')),
  question text not null check (char_length(trim(question)) >= 3),
  due_at timestamptz not null,
  status text not null default 'open' check (status in ('open','answered','overdue','waived')),
  answered_evidence_id uuid references dispute_evidence(id),
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists dispute_info_requests_idx on dispute_info_requests(dispute_id, status);

-- Controlled discussion channel: stays open when the ordinary chat is restricted.
create table if not exists dispute_messages (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  author_id uuid not null references profiles(id),
  author_kind text not null check (author_kind in ('party','mediator')),
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists dispute_messages_idx on dispute_messages(dispute_id, created_at);
create trigger dispute_messages_append_only before update or delete on dispute_messages for each row execute function block_ledger_mutation();

create table if not exists dispute_chat_restrictions (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  scope_type text not null check (scope_type in ('conversation','sourcing_request')),
  scope_id uuid not null,
  reason text not null check (char_length(trim(reason)) >= 10),
  status text not null default 'active' check (status in ('active','lifted')),
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  review_due_at timestamptz not null,
  lifted_by uuid references profiles(id),
  lifted_at timestamptz,
  lift_note text
);
create unique index if not exists dispute_chat_restrictions_one_active on dispute_chat_restrictions(scope_type, scope_id) where status = 'active';

-- ---- Resolution proposals -------------------------------------------------------------------------------------------
create table if not exists dispute_proposals (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  version int not null,
  status text not null default 'draft' check (status in ('draft','published','accepted','rejected','superseded','withdrawn','expired','executed')),
  summary text not null default '',
  established_facts jsonb not null default '[]',
  evidence_considered uuid[] not null default '{}',
  findings text not null default '',
  policy_refs text[] not null default '{}',
  outcome_kind text not null default 'no_financial_action' check (outcome_kind in ('release_to_seller','refund_buyer','split','no_financial_action')),
  seller_bps int check (seller_bps between 0 and 10000),
  fee_allocation text,
  required_actions jsonb not null default '[]',      -- [{party, action, due}] handover / return / other non-money steps
  implementation_note text not null default '',
  required_parties uuid[] not null default '{}',
  response_deadline timestamptz,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (dispute_id, version),
  check (outcome_kind <> 'split' or seller_bps is not null),
  check (outcome_kind <> 'release_to_seller' or seller_bps = 10000),
  check (outcome_kind <> 'refund_buyer' or seller_bps = 0)
);
-- Once published, the terms are frozen; only the status may move on. A material change is a NEW version.
create or replace function dispute_proposals_freeze() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'A published proposal can''t be deleted.' using errcode = 'restrict_violation'; end if;
    return old;
  end if;
  if old.status <> 'draft' and (new.summary, new.established_facts, new.evidence_considered, new.findings, new.policy_refs, new.outcome_kind, new.seller_bps, new.fee_allocation, new.required_actions, new.implementation_note, new.required_parties, new.response_deadline, new.version)
     is distinct from (old.summary, old.established_facts, old.evidence_considered, old.findings, old.policy_refs, old.outcome_kind, old.seller_bps, old.fee_allocation, old.required_actions, old.implementation_note, old.required_parties, old.response_deadline, old.version) then
    raise exception 'A published proposal can''t be edited. Publish a new version instead.' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger dispute_proposals_freeze_trg before update or delete on dispute_proposals for each row execute function dispute_proposals_freeze();

create table if not exists dispute_proposal_responses (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references dispute_proposals(id) on delete cascade,
  user_id uuid not null references profiles(id),
  decision text not null check (decision in ('accept','reject')),
  reason text,
  created_at timestamptz not null default now(),
  unique (proposal_id, user_id),
  check (decision <> 'reject' or char_length(trim(coalesce(reason, ''))) >= 5)
);
create trigger dispute_proposal_responses_append_only before update or delete on dispute_proposal_responses for each row execute function block_ledger_mutation();

-- ---- Execution -----------------------------------------------------------------------------------------------------
create table if not exists dispute_execution_tasks (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  source_type text not null check (source_type in ('proposal','jury_decision')),
  source_id uuid not null,
  kind text not null check (kind in ('settlement','manual_action')),
  instruction jsonb not null,
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending_approval' check (status in ('pending_approval','approved','executing','succeeded','failed','cancelled')),
  needs_second_approval boolean not null default false,
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  second_approved_by uuid references profiles(id),
  second_approved_at timestamptz,
  executed_at timestamptz,
  failure_reason text,
  provider_ref text,
  not_before timestamptz,                     -- e.g. the end of an appeal window
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (second_approved_by is null or second_approved_by <> approved_by)
);
create index if not exists dispute_tasks_idx on dispute_execution_tasks(status, created_at);

-- ---- Access ------------------------------------------------------------------------------------------------------------
create or replace function _dispute_party(p_dispute uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = auth.uid())
$$;
create or replace function _dispute_staff(p_dispute uuid) returns boolean language sql stable security definer set search_path = public as $$
  select staff_has_role('dispute_mediator') or staff_has_role('finance_operator') or staff_has_role('jury_coordinator') or staff_has_role('support_lead')
$$;
revoke all on function _dispute_party(uuid) from public, anon; revoke all on function _dispute_staff(uuid) from public, anon;
grant execute on function _dispute_party(uuid) to authenticated; grant execute on function _dispute_staff(uuid) to authenticated;

alter table disputes enable row level security;
alter table dispute_participants enable row level security;
alter table dispute_events enable row level security;
alter table dispute_evidence enable row level security;
alter table dispute_bundle_items enable row level security;
alter table dispute_info_requests enable row level security;
alter table dispute_messages enable row level security;
alter table dispute_chat_restrictions enable row level security;
alter table dispute_proposals enable row level security;
alter table dispute_proposal_responses enable row level security;
alter table dispute_execution_tasks enable row level security;

-- Table-level reads exist so realtime works and the person's own cases list is cheap; the full case view goes through dispute_case().
create policy disputes_party on disputes for select using (_dispute_party(id));
create policy disputes_staff on disputes for select using (_dispute_staff(id));
create policy dispute_participants_party on dispute_participants for select using (_dispute_party(dispute_id));
create policy dispute_participants_staff on dispute_participants for select using (_dispute_staff(dispute_id));
create policy dispute_messages_party on dispute_messages for select using (_dispute_party(dispute_id));
create policy dispute_messages_staff on dispute_messages for select using (staff_has_role('dispute_mediator'));
create policy dispute_restrictions_party on dispute_chat_restrictions for select using (_dispute_party(dispute_id));
create policy dispute_restrictions_staff on dispute_chat_restrictions for select using (_dispute_staff(dispute_id));
create policy dispute_info_requests_party on dispute_info_requests for select using (_dispute_party(dispute_id));
create policy dispute_info_requests_staff on dispute_info_requests for select using (staff_has_role('dispute_mediator'));
create policy dispute_evidence_party on dispute_evidence for select using (_dispute_party(dispute_id) and kind <> 'mediator_note');
create policy dispute_evidence_staff on dispute_evidence for select using (staff_has_role('dispute_mediator'));
create policy dispute_events_party on dispute_events for select using (_dispute_party(dispute_id) and kind not like 'internal%');
create policy dispute_events_staff on dispute_events for select using (_dispute_staff(dispute_id));
create policy dispute_proposals_party on dispute_proposals for select using (_dispute_party(dispute_id) and status <> 'draft');
create policy dispute_proposals_staff on dispute_proposals for select using (staff_has_role('dispute_mediator'));
create policy dispute_responses_party on dispute_proposal_responses for select using (exists (select 1 from dispute_proposals p where p.id = proposal_id and _dispute_party(p.dispute_id)));
create policy dispute_responses_staff on dispute_proposal_responses for select using (staff_has_role('dispute_mediator') or staff_has_role('finance_operator'));
create policy dispute_tasks_staff on dispute_execution_tasks for select using (staff_has_role('dispute_mediator') or staff_has_role('finance_operator'));
create policy dispute_tasks_party on dispute_execution_tasks for select using (_dispute_party(dispute_id));
-- dispute_bundle_items: no direct reads; dispute_case()/jury functions return it.

-- ---- Rules -------------------------------------------------------------------------------------------------------------
create or replace function dispute_transition_allowed(p_from text, p_to text) returns boolean language sql immutable as $$
  select (p_from, p_to) in (
    ('opened','investigating'),('opened','withdrawn'),
    ('investigating','proposal_out'),('investigating','escalated'),('investigating','withdrawn'),
    ('proposal_out','accepted'),('proposal_out','investigating'),('proposal_out','escalated'),
    ('accepted','executing'),('accepted','resolved'),
    ('executing','resolved'),
    ('escalated','jury_voting'),('escalated','investigating'),
    ('jury_voting','decided'),('jury_voting','escalated'),
    ('decided','executing'),('decided','appealed'),('decided','resolved'),('decided','investigating'),
    ('appealed','jury_voting'),('appealed','decided'),
    ('resolved','closed'),('withdrawn','closed'))
$$;

create or replace function _dispute_log(p_dispute uuid, p_kind text, p_detail jsonb default '{}') returns void language plpgsql security definer set search_path = public as $$
begin
  insert into dispute_events (dispute_id, actor_id, kind, detail) values (p_dispute, auth.uid(), p_kind, coalesce(p_detail, '{}'));
end $$;
revoke all on function _dispute_log(uuid, text, jsonb) from public, anon, authenticated;

create or replace function _dispute_set_status(p_dispute uuid, p_to text) returns void language plpgsql security definer set search_path = public as $$
declare v_from text;
begin
  select status into v_from from disputes where id = p_dispute for update;
  if not dispute_transition_allowed(v_from, p_to) then raise exception 'A dispute that is % can''t move to %.', v_from, p_to using errcode = 'check_violation'; end if;
  update disputes set status = p_to, updated_at = now(),
    resolved_at = case when p_to = 'resolved' then now() else resolved_at end where id = p_dispute;
  perform _dispute_log(p_dispute, 'status', jsonb_build_object('from', v_from, 'to', p_to));
end $$;
revoke all on function _dispute_set_status(uuid, text) from public, anon, authenticated;

create or replace function _dispute_notify_parties(p_dispute uuid, p_event text, p_title text, p_body text, p_except uuid default null) returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select user_id from dispute_participants where dispute_id = p_dispute and user_id is distinct from p_except loop
    perform _notify(r.user_id, p_event, p_title, p_body);
  end loop;
end $$;
revoke all on function _dispute_notify_parties(uuid, text, text, text, uuid) from public, anon, authenticated;

-- ---- Open --------------------------------------------------------------------------------------------------------------
-- Internal creator (also used by the open-dispute Edge Function, which also places the order on hold).
create or replace function _dispute_create(p_user uuid, p_subject_type text, p_subject_id uuid, p_category text, p_description text, p_requested text,
  p_amount bigint, p_currency text, p_urgency text, p_concern boolean, p_evidence jsonb, p_hold boolean, p_ticket uuid default null)
returns disputes language plpgsql security definer set search_path = public as $$
declare v_d disputes; r record;
begin
  if not is_transaction_party(p_subject_type, p_subject_id, p_user) then raise exception 'You can only open a dispute on a transaction you take part in.' using errcode = 'insufficient_privilege'; end if;
  if exists (select 1 from disputes where subject_type = p_subject_type and subject_id = p_subject_id and status not in ('resolved','withdrawn','closed')) then
    raise exception 'There is already an open dispute on this transaction.' using errcode = 'unique_violation';
  end if;
  insert into disputes (subject_type, subject_id, opened_by, category, description, requested_outcome, amount_minor, currency, urgency, safety_or_fraud_concern, hold_applied, ticket_id)
  values (p_subject_type, p_subject_id, p_user, p_category, p_description, p_requested, p_amount, p_currency, coalesce(p_urgency, 'normal'), coalesce(p_concern, false), coalesce(p_hold, false), p_ticket)
  returning * into v_d;
  insert into dispute_participants (dispute_id, user_id, party_role) select v_d.id, t.user_id, t.party_role from transaction_party_list(p_subject_type, p_subject_id) t on conflict do nothing;
  insert into dispute_evidence (dispute_id, kind, author_id, body, attachments) values (v_d.id, 'statement', p_user, p_description, coalesce(p_evidence, '[]'));
  insert into dispute_events (dispute_id, actor_id, kind, detail) values (v_d.id, p_user, 'opened', jsonb_build_object('category', p_category, 'hold', coalesce(p_hold, false), 'concern', coalesce(p_concern, false)));
  for r in select user_id from dispute_participants where dispute_id = v_d.id and user_id <> p_user loop
    perform _notify(r.user_id, 'dispute_opened', 'A dispute was opened (' || v_d.ref || ')', 'A dispute was opened on a transaction you take part in. You can read it and respond in your Disputes page.');
  end loop;
  return v_d;
end $$;
revoke all on function _dispute_create(uuid, text, uuid, text, text, text, bigint, text, text, boolean, jsonb, boolean, uuid) from public, anon, authenticated;

create or replace function dispute_open(p_subject_type text, p_subject_id uuid, p_category text, p_description text, p_requested text,
  p_amount bigint default null, p_currency text default null, p_urgency text default 'normal', p_concern boolean default false, p_evidence jsonb default '[]')
returns disputes language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  -- This path records the case without changing the transaction's state. A buyer's order dispute that must hold the funds goes through
  -- the open-dispute function, which also moves the order to DISPUTED; a mediator can apply a hold later.
  return _dispute_create(auth.uid(), p_subject_type, p_subject_id, p_category, p_description, p_requested, p_amount, p_currency, p_urgency, p_concern, p_evidence, false);
end $$;
grant execute on function dispute_open(text, uuid, text, text, text, bigint, text, text, boolean, jsonb) to authenticated;

-- ---- Mediator -----------------------------------------------------------------------------------------------------------
create or replace function dispute_assign(p_dispute uuid, p_mediator uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_d disputes;
begin
  perform assert_staff(array['dispute_mediator','support_lead']);
  select * into v_d from disputes where id = p_dispute for update;
  if not found then raise exception 'Dispute not found.'; end if;
  if p_mediator is distinct from auth.uid() and not staff_has_role('support_lead') then raise exception 'Only a support lead can assign a dispute to someone else.' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from staff_members where user_id = p_mediator and active and 'dispute_mediator' = any(roles)) then raise exception 'That person is not a dispute mediator.'; end if;
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_mediator) then raise exception 'A mediator can''t handle a dispute they take part in.' using errcode = 'check_violation'; end if;
  update disputes set mediator_id = p_mediator, updated_at = now() where id = p_dispute;
  if v_d.status = 'opened' then perform _dispute_set_status(p_dispute, 'investigating'); end if;
  perform _dispute_log(p_dispute, 'assigned', jsonb_build_object('mediator', p_mediator));
  perform _dispute_notify_parties(p_dispute, 'dispute_assigned', 'A mediator was assigned (' || v_d.ref || ')', 'A TES mediator is now reviewing your dispute.');
end $$;
grant execute on function dispute_assign(uuid, uuid) to authenticated;

create or replace function _assert_mediator(p_dispute uuid) returns disputes language plpgsql stable security definer set search_path = public as $$
declare v_d disputes;
begin
  perform assert_staff(array['dispute_mediator']);
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  if v_d.mediator_id is distinct from auth.uid() then raise exception 'Only the assigned mediator can do this.' using errcode = 'insufficient_privilege'; end if;
  return v_d;
end $$;
revoke all on function _assert_mediator(uuid) from public, anon, authenticated;

create or replace function dispute_request_info(p_dispute uuid, p_asked_of uuid, p_kind text, p_question text, p_hours int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_id uuid; v_hours int;
begin
  v_d := _assert_mediator(p_dispute);
  if v_d.status in ('resolved','closed','withdrawn') then raise exception 'This dispute is finished.'; end if;
  if not exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_asked_of) then raise exception 'That person is not part of this dispute.'; end if;
  select coalesce(p_hours, info_request_hours) into v_hours from dispute_settings;
  insert into dispute_info_requests (dispute_id, asked_of, kind, question, due_at, created_by) values (p_dispute, p_asked_of, p_kind, p_question, now() + make_interval(hours => v_hours), auth.uid()) returning id into v_id;
  perform _dispute_log(p_dispute, 'info_requested', jsonb_build_object('asked_of', p_asked_of, 'kind', p_kind, 'request', v_id));
  perform _notify(p_asked_of, 'dispute_info_request', 'The mediator needs information (' || v_d.ref || ')', p_question);
  return v_id;
end $$;
grant execute on function dispute_request_info(uuid, uuid, text, text, int) to authenticated;

-- Parties answer or add evidence; the mediator can add notes. Everything is stored under its true kind.
create or replace function dispute_add_evidence(p_dispute uuid, p_body text, p_attachments jsonb default '[]', p_info_request uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_id uuid; v_kind text; v_party boolean;
begin
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  v_party := _dispute_party(p_dispute);
  if not v_party and not (staff_has_role('dispute_mediator') and v_d.mediator_id = auth.uid()) then raise exception 'You''re not part of this dispute.' using errcode = 'insufficient_privilege'; end if;
  if v_d.status in ('resolved','closed','withdrawn') then raise exception 'This dispute is finished; evidence can no longer be added.' using errcode = 'check_violation'; end if;
  if coalesce(trim(p_body), '') = '' and jsonb_array_length(coalesce(p_attachments, '[]')) = 0 then raise exception 'Add a statement or an attachment.'; end if;
  v_kind := case when v_party then case when jsonb_array_length(coalesce(p_attachments, '[]')) > 0 and coalesce(trim(p_body), '') = '' then 'original' else 'statement' end else 'mediator_note' end;
  insert into dispute_evidence (dispute_id, kind, author_id, body, attachments) values (p_dispute, v_kind, auth.uid(), coalesce(p_body, ''), coalesce(p_attachments, '[]')) returning id into v_id;
  if p_info_request is not null then
    update dispute_info_requests set status = 'answered', answered_evidence_id = v_id where id = p_info_request and dispute_id = p_dispute and asked_of = auth.uid() and status in ('open','overdue');
  end if;
  perform _dispute_log(p_dispute, case when v_kind = 'mediator_note' then 'internal_note' else 'evidence_added' end, jsonb_build_object('evidence', v_id, 'kind', v_kind));
  return v_id;
end $$;
grant execute on function dispute_add_evidence(uuid, text, jsonb, uuid) to authenticated;

create or replace function dispute_post_message(p_dispute uuid, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_id uuid; v_kind text;
begin
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  if _dispute_party(p_dispute) then v_kind := 'party';
  elsif staff_has_role('dispute_mediator') and v_d.mediator_id = auth.uid() then v_kind := 'mediator';
  else raise exception 'You''re not part of this dispute.' using errcode = 'insufficient_privilege'; end if;
  if v_d.status in ('resolved','closed','withdrawn') then raise exception 'This dispute is finished.' using errcode = 'check_violation'; end if;
  insert into dispute_messages (dispute_id, author_id, author_kind, body) values (p_dispute, auth.uid(), v_kind, p_body) returning id into v_id;
  if v_kind = 'mediator' then perform _dispute_notify_parties(p_dispute, 'dispute_message', 'New message from your mediator (' || v_d.ref || ')', left(p_body, 140)); end if;
  return v_id;
end $$;
grant execute on function dispute_post_message(uuid, text) to authenticated;

create or replace function dispute_add_to_bundle(p_dispute uuid, p_evidence uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _assert_mediator(p_dispute);
  if not exists (select 1 from dispute_evidence where id = p_evidence and dispute_id = p_dispute and kind <> 'mediator_note') then raise exception 'Only party statements, original evidence and provider records can go into the jury bundle.'; end if;
  insert into dispute_bundle_items (dispute_id, evidence_id, added_by) values (p_dispute, p_evidence, auth.uid()) on conflict do nothing;
  perform _dispute_log(p_dispute, 'bundle_item_added', jsonb_build_object('evidence', p_evidence));
end $$;
grant execute on function dispute_add_to_bundle(uuid, uuid) to authenticated;

-- ---- Chat review and restriction ----------------------------------------------------------------------------------------
-- Read-only: the mediator sees the relevant conversation as it was written. Every call is logged, with the reason.
create or replace function dispute_review_chat(p_dispute uuid, p_purpose text, p_export boolean default false)
returns table (message_id uuid, sender_id uuid, sender_name text, body text, created_at timestamptz, channel text)
language plpgsql security definer set search_path = public as $$
declare v_d disputes;
begin
  v_d := _assert_mediator(p_dispute);
  if coalesce(trim(p_purpose), '') = '' or char_length(trim(p_purpose)) < 3 then raise exception 'State why you need to read this conversation.'; end if;
  perform log_sensitive_access(case when p_export then 'export' else 'view_chat' end, v_d.subject_type, v_d.subject_id, p_dispute, p_purpose);
  perform _dispute_log(p_dispute, 'internal_chat_reviewed', jsonb_build_object('export', p_export));
  if v_d.subject_type = 'order' then
    return query select m.id, m.sender_user_id, pr.display_name, m.body, m.created_at, m.channel::text
      from messages m join conversations c on c.id = m.conversation_id left join profiles pr on pr.id = m.sender_user_id
     where c.order_id = v_d.subject_id order by m.created_at;
  else
    return query select m.id, m.sender_id, pr.display_name, m.body, m.created_at, 'in_app'::text
      from sourcing_messages m left join profiles pr on pr.id = m.sender_id where m.request_id = v_d.subject_id order by m.created_at;
  end if;
end $$;
grant execute on function dispute_review_chat(uuid, text, boolean) to authenticated;

create or replace function dispute_restrict_chat(p_dispute uuid, p_reason text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_scope uuid; v_type text; v_id uuid; v_hours int;
begin
  v_d := _assert_mediator(p_dispute);
  if char_length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Give a clear reason (at least 10 characters).'; end if;
  if v_d.subject_type = 'order' then
    select c.id into v_scope from conversations c where c.order_id = v_d.subject_id order by c.created_at limit 1; v_type := 'conversation';
    if v_scope is null then raise exception 'This transaction has no conversation to restrict.'; end if;
  else v_scope := v_d.subject_id; v_type := 'sourcing_request'; end if;
  select restriction_review_hours into v_hours from dispute_settings;
  insert into dispute_chat_restrictions (dispute_id, scope_type, scope_id, reason, created_by, review_due_at) values (p_dispute, v_type, v_scope, p_reason, auth.uid(), now() + make_interval(hours => v_hours)) returning id into v_id;
  perform _dispute_log(p_dispute, 'chat_restricted', jsonb_build_object('restriction', v_id, 'reason', p_reason));
  perform _dispute_notify_parties(p_dispute, 'dispute_chat_restricted', 'Chat paused on this transaction (' || v_d.ref || ')', 'Your mediator paused new messages in this transaction''s chat while the dispute is reviewed. Existing messages are kept. Reason: ' || p_reason || ' You can keep talking in the dispute discussion and you can still contact support.');
  return v_id;
end $$;
grant execute on function dispute_restrict_chat(uuid, text) to authenticated;

create or replace function dispute_lift_chat_restriction(p_restriction uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_r dispute_chat_restrictions; v_d disputes;
begin
  select * into v_r from dispute_chat_restrictions where id = p_restriction for update;
  if not found or v_r.status <> 'active' then raise exception 'No active restriction found.'; end if;
  -- The mediator or a support lead can lift it (a second pair of eyes).
  select * into v_d from disputes where id = v_r.dispute_id;
  if not (staff_has_role('support_lead') or (staff_has_role('dispute_mediator') and v_d.mediator_id = auth.uid())) then raise exception 'Only the mediator or a support lead can lift this.' using errcode = 'insufficient_privilege'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a note explaining why it is being lifted.'; end if;
  update dispute_chat_restrictions set status = 'lifted', lifted_by = auth.uid(), lifted_at = now(), lift_note = p_note where id = p_restriction;
  perform _dispute_log(v_r.dispute_id, 'chat_unlocked', jsonb_build_object('restriction', p_restriction, 'note', p_note));
  perform _dispute_notify_parties(v_r.dispute_id, 'dispute_chat_unlocked', 'Chat is open again (' || v_d.ref || ')', 'New messages are allowed again on this transaction.');
end $$;
grant execute on function dispute_lift_chat_restriction(uuid, text) to authenticated;

-- A restriction blocks new messages from the parties in that one conversation. Staff relays, system messages and old messages are untouched.
create or replace function enforce_dispute_chat_restriction() returns trigger language plpgsql security definer set search_path = public as $$
declare v_scope uuid; v_type text; v_sender uuid;
begin
  if tg_table_name = 'messages' then v_scope := new.conversation_id; v_type := 'conversation'; v_sender := new.sender_user_id;
  else v_scope := new.request_id; v_type := 'sourcing_request'; v_sender := new.sender_id; end if;
  if v_sender is null then return new; end if;
  if exists (select 1 from dispute_chat_restrictions r join disputes d on d.id = r.dispute_id
              where r.status = 'active' and r.scope_type = v_type and r.scope_id = v_scope and d.mediator_id is distinct from v_sender) then
    raise exception 'New messages are paused in this chat while a mediator reviews the dispute. You can use the dispute discussion or contact support.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists messages_dispute_restriction on messages;
create trigger messages_dispute_restriction before insert on messages for each row execute function enforce_dispute_chat_restriction();
drop trigger if exists sourcing_messages_dispute_restriction on sourcing_messages;
create trigger sourcing_messages_dispute_restriction before insert on sourcing_messages for each row execute function enforce_dispute_chat_restriction();

-- ---- Proposals -----------------------------------------------------------------------------------------------------------
create or replace function dispute_save_proposal(p_dispute uuid, p_summary text, p_facts jsonb, p_evidence uuid[], p_findings text, p_policy text[], p_outcome text, p_seller_bps int,
  p_fee_allocation text, p_actions jsonb, p_implementation text, p_required uuid[]) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_p dispute_proposals; v_ver int; v_id uuid;
begin
  v_d := _assert_mediator(p_dispute);
  if v_d.status not in ('investigating','proposal_out') then raise exception 'A proposal can only be drafted while the dispute is being investigated.' using errcode = 'check_violation'; end if;
  select * into v_p from dispute_proposals where dispute_id = p_dispute and status = 'draft' order by version desc limit 1;
  if found then
    update dispute_proposals set summary = p_summary, established_facts = coalesce(p_facts, '[]'), evidence_considered = coalesce(p_evidence, '{}'), findings = p_findings, policy_refs = coalesce(p_policy, '{}'),
      outcome_kind = p_outcome, seller_bps = p_seller_bps, fee_allocation = p_fee_allocation, required_actions = coalesce(p_actions, '[]'), implementation_note = p_implementation, required_parties = coalesce(p_required, '{}')
     where id = v_p.id returning id into v_id;
  else
    select coalesce(max(version), 0) + 1 into v_ver from dispute_proposals where dispute_id = p_dispute;
    insert into dispute_proposals (dispute_id, version, summary, established_facts, evidence_considered, findings, policy_refs, outcome_kind, seller_bps, fee_allocation, required_actions, implementation_note, required_parties, created_by)
    values (p_dispute, v_ver, p_summary, coalesce(p_facts, '[]'), coalesce(p_evidence, '{}'), p_findings, coalesce(p_policy, '{}'), p_outcome, p_seller_bps, p_fee_allocation, coalesce(p_actions, '[]'), p_implementation, coalesce(p_required, '{}'), auth.uid()) returning id into v_id;
  end if;
  return v_id;
end $$;
grant execute on function dispute_save_proposal(uuid, text, jsonb, uuid[], text, text[], text, int, text, jsonb, text, uuid[]) to authenticated;

create or replace function dispute_publish_proposal(p_proposal uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_p dispute_proposals; v_d disputes; v_hours int; v_u uuid;
begin
  select * into v_p from dispute_proposals where id = p_proposal for update;
  if not found then raise exception 'Proposal not found.'; end if;
  v_d := _assert_mediator(v_p.dispute_id);
  if v_p.status <> 'draft' then raise exception 'Only a draft can be published.'; end if;
  if char_length(trim(v_p.summary)) < 10 or char_length(trim(v_p.findings)) < 10 or char_length(trim(v_p.implementation_note)) < 5 then raise exception 'A proposal needs a summary, findings and an implementation note.'; end if;
  if cardinality(v_p.required_parties) = 0 then raise exception 'Choose which parties must respond.'; end if;
  foreach v_u in array v_p.required_parties loop
    if not exists (select 1 from dispute_participants where dispute_id = v_p.dispute_id and user_id = v_u) then raise exception 'A required party is not part of this dispute.'; end if;
  end loop;
  -- Anyone whose money or obligations are touched must be required.
  if v_p.outcome_kind <> 'no_financial_action' and not (select array_agg(user_id) @> array[(select opened_by from disputes where id = v_p.dispute_id)] from dispute_participants where dispute_id = v_p.dispute_id and user_id = any(v_p.required_parties)) then
    raise exception 'The person who opened the dispute must be a required party.';
  end if;
  select proposal_response_hours into v_hours from dispute_settings;
  -- A new published version replaces the previous one; earlier acceptances belong to the old version and no longer count.
  update dispute_proposals set status = 'superseded' where dispute_id = v_p.dispute_id and status = 'published';
  update dispute_proposals set status = 'published', published_at = now(), response_deadline = now() + make_interval(hours => v_hours) where id = p_proposal;
  if v_d.status = 'investigating' then perform _dispute_set_status(v_p.dispute_id, 'proposal_out'); end if;
  perform _dispute_log(v_p.dispute_id, 'proposal_published', jsonb_build_object('proposal', p_proposal, 'version', v_p.version));
  foreach v_u in array v_p.required_parties loop
    perform _notify(v_u, 'dispute_proposal', 'A resolution was proposed (' || v_d.ref || ')', 'Read the proposal and accept or reject it in your Disputes page.');
  end loop;
end $$;
grant execute on function dispute_publish_proposal(uuid) to authenticated;

create or replace function _dispute_create_tasks(p_dispute uuid, p_source_type text, p_source_id uuid, p_outcome text, p_seller_bps int, p_note text) returns int language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_s dispute_settings; v_amount bigint := 0; v_cur text; v_n int := 0; v_total numeric;
begin
  select * into v_d from disputes where id = p_dispute; select * into v_s from dispute_settings;
  if p_outcome in ('release_to_seller','refund_buyer','split') then
    if v_d.subject_type = 'order' then
      select round(o.total * 100)::bigint, o.currency into v_amount, v_cur from orders o where o.id = v_d.subject_id;
    else
      select coalesce(r.reserved_minor, 0), r.currency into v_amount, v_cur from sourcing_requests r where r.id = v_d.subject_id;
    end if;
    insert into dispute_execution_tasks (dispute_id, source_type, source_id, kind, instruction, amount_minor, currency, needs_second_approval, idempotency_key)
    values (p_dispute, p_source_type, p_source_id, 'settlement', jsonb_build_object('subject_type', v_d.subject_type, 'subject_id', v_d.subject_id, 'seller_bps', p_seller_bps, 'outcome', p_outcome, 'note', p_note),
            coalesce(v_amount, 0), v_cur, coalesce(v_amount, 0) >= v_s.high_value_minor, 'dispute-task:' || p_source_type || ':' || p_source_id::text || ':settlement') on conflict do nothing;
    v_n := v_n + 1;
  end if;
  return v_n;
end $$;
revoke all on function _dispute_create_tasks(uuid, text, uuid, text, int, text) from public, anon, authenticated;

-- Each required party answers once. Silence is never consent: nothing happens until every required party has explicitly accepted THIS version.
create or replace function dispute_respond(p_proposal uuid, p_decision text, p_reason text default null) returns text language plpgsql security definer set search_path = public as $$
declare v_p dispute_proposals; v_d disputes; v_s dispute_settings; v_accepts int; v_needed int; v_tasks int;
begin
  select * into v_p from dispute_proposals where id = p_proposal for update;
  if not found then raise exception 'Proposal not found.'; end if;
  select * into v_d from disputes where id = v_p.dispute_id for update; select * into v_s from dispute_settings;
  if v_p.status <> 'published' then raise exception 'This proposal is no longer open for responses.' using errcode = 'check_violation'; end if;
  if not (auth.uid() = any(v_p.required_parties)) then raise exception 'This proposal doesn''t need your response.' using errcode = 'insufficient_privilege'; end if;
  if v_p.response_deadline < now() then raise exception 'The response deadline has passed. Silence is not treated as agreement; the mediator will decide the next step.' using errcode = 'check_violation'; end if;
  if p_decision = 'reject' and char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Please say why you reject it.'; end if;
  insert into dispute_proposal_responses (proposal_id, user_id, decision, reason) values (p_proposal, auth.uid(), p_decision, p_reason);
  perform _dispute_log(v_p.dispute_id, 'proposal_response', jsonb_build_object('proposal', p_proposal, 'version', v_p.version, 'decision', p_decision));
  if p_decision = 'reject' then
    update dispute_proposals set status = 'rejected' where id = p_proposal;
    perform _dispute_log(v_p.dispute_id, 'proposal_rejected', jsonb_build_object('proposal', p_proposal, 'by', auth.uid()));
    -- A rejection never moves money. It either goes back to the mediator or on to adjudication, per setting.
    if v_s.auto_escalate_on_reject then perform _dispute_set_status(v_p.dispute_id, 'escalated');
    else perform _dispute_set_status(v_p.dispute_id, 'investigating'); end if;
    if v_d.mediator_id is not null then perform _notify(v_d.mediator_id, 'dispute_rejected', 'Proposal rejected (' || v_d.ref || ')', 'A required party rejected version ' || v_p.version || '.'); end if;
    return 'rejected';
  end if;
  select count(*) into v_accepts from dispute_proposal_responses where proposal_id = p_proposal and decision = 'accept' and user_id = any(v_p.required_parties);
  v_needed := cardinality(v_p.required_parties);
  if v_accepts = v_needed then
    update dispute_proposals set status = 'accepted' where id = p_proposal;
    perform _dispute_set_status(v_p.dispute_id, 'accepted');
    update disputes set outcome_kind = 'mediated' where id = v_p.dispute_id;
    perform _dispute_log(v_p.dispute_id, 'proposal_accepted', jsonb_build_object('proposal', p_proposal, 'version', v_p.version));
    v_tasks := _dispute_create_tasks(v_p.dispute_id, 'proposal', p_proposal, v_p.outcome_kind, v_p.seller_bps, v_p.implementation_note);
    if v_tasks > 0 then perform _dispute_set_status(v_p.dispute_id, 'executing'); else
      update disputes set resolution_summary = v_p.summary where id = v_p.dispute_id;
      perform _dispute_set_status(v_p.dispute_id, 'resolved');
    end if;
    perform _dispute_notify_parties(v_p.dispute_id, 'dispute_accepted', 'Everyone accepted the resolution (' || v_d.ref || ')', 'The agreed resolution is being carried out.');
    return 'accepted';
  end if;
  return 'waiting';
end $$;
grant execute on function dispute_respond(uuid, text, text) to authenticated;

-- Proposals whose deadline passed with missing answers are closed as expired (not accepted); the mediator decides what comes next.
create or replace function dispute_expire_proposals() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select p.id, p.dispute_id from dispute_proposals p where p.status = 'published' and p.response_deadline < now() loop
    update dispute_proposals set status = 'expired' where id = r.id;
    insert into dispute_events (dispute_id, kind, detail) values (r.dispute_id, 'proposal_expired', jsonb_build_object('proposal', r.id));
    if exists (select 1 from disputes where id = r.dispute_id and status = 'proposal_out') then perform _dispute_set_status(r.dispute_id, 'investigating'); end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function dispute_expire_proposals() from public, anon, authenticated;

create or replace function dispute_withdraw_proposal(p_proposal uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_p dispute_proposals;
begin
  select * into v_p from dispute_proposals where id = p_proposal for update;
  if not found then raise exception 'Proposal not found.'; end if;
  perform _assert_mediator(v_p.dispute_id);
  if v_p.status <> 'published' then raise exception 'Only an open proposal can be withdrawn.'; end if;
  update dispute_proposals set status = 'withdrawn' where id = p_proposal;
  perform _dispute_set_status(v_p.dispute_id, 'investigating');
  perform _dispute_log(v_p.dispute_id, 'proposal_withdrawn', jsonb_build_object('proposal', p_proposal, 'note', p_note));
end $$;
grant execute on function dispute_withdraw_proposal(uuid, text) to authenticated;

create or replace function dispute_escalate(p_dispute uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _assert_mediator(p_dispute);
  if char_length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Say why this needs adjudication.'; end if;
  update dispute_proposals set status = 'withdrawn' where dispute_id = p_dispute and status = 'published';
  perform _dispute_set_status(p_dispute, 'escalated');
  perform _dispute_log(p_dispute, 'escalated', jsonb_build_object('reason', p_reason));
  perform _dispute_notify_parties(p_dispute, 'dispute_escalated', 'Your dispute is going to adjudication', 'The mediation did not settle the dispute. You will see the next steps in your Disputes page.');
end $$;
grant execute on function dispute_escalate(uuid, text) to authenticated;

-- ---- Execution (separation of duties) --------------------------------------------------------------------------------------
-- A finance operator approves; the mediator who proposed and anyone who is a party can never approve. Large amounts need two different approvers.
create or replace function dispute_approve_task(p_task uuid, p_note text default null) returns text language plpgsql security definer set search_path = public as $$
declare t dispute_execution_tasks; d disputes;
begin
  perform assert_staff(array['finance_operator']);
  select * into t from dispute_execution_tasks where id = p_task for update;
  if not found then raise exception 'Task not found.'; end if;
  select * into d from disputes where id = t.dispute_id;
  if t.not_before is not null and t.not_before > now() then raise exception 'This can''t be approved until % (appeal window).', t.not_before using errcode = 'check_violation'; end if;
  if d.mediator_id = auth.uid() then raise exception 'The mediator on a case can''t approve its payments.' using errcode = 'insufficient_privilege'; end if;
  if exists (select 1 from dispute_participants where dispute_id = t.dispute_id and user_id = auth.uid()) then raise exception 'You can''t approve a payment on a dispute you take part in.' using errcode = 'insufficient_privilege'; end if;
  if t.status = 'pending_approval' and t.approved_by is null then
    update dispute_execution_tasks set approved_by = auth.uid(), approved_at = now(), status = case when needs_second_approval then 'pending_approval' else 'approved' end, updated_at = now() where id = p_task;
    perform _dispute_log(t.dispute_id, 'task_approved', jsonb_build_object('task', p_task, 'step', 1, 'note', p_note));
    return case when t.needs_second_approval then 'needs_second_approval' else 'approved' end;
  elsif t.status = 'pending_approval' and t.needs_second_approval and t.second_approved_by is null then
    if t.approved_by = auth.uid() then raise exception 'A second, different approver is required.' using errcode = 'insufficient_privilege'; end if;
    update dispute_execution_tasks set second_approved_by = auth.uid(), second_approved_at = now(), status = 'approved', updated_at = now() where id = p_task;
    perform _dispute_log(t.dispute_id, 'task_approved', jsonb_build_object('task', p_task, 'step', 2, 'note', p_note));
    return 'approved';
  end if;
  raise exception 'This task can''t be approved in its current state (%).', t.status using errcode = 'check_violation';
end $$;
grant execute on function dispute_approve_task(uuid, text) to authenticated;

-- Called only by the execute-dispute-task Edge Function (service role) around the real ledger/provider action.
create or replace function dispute_task_begin(p_task uuid) returns dispute_execution_tasks language plpgsql security definer set search_path = public as $$
declare t dispute_execution_tasks;
begin
  select * into t from dispute_execution_tasks where id = p_task for update;
  if not found then raise exception 'Task not found.'; end if;
  if t.status not in ('approved','failed') then raise exception 'Only an approved task can run (it is %).', t.status using errcode = 'check_violation'; end if;
  update dispute_execution_tasks set status = 'executing', updated_at = now() where id = p_task returning * into t;
  return t;
end $$;
create or replace function dispute_task_finish(p_task uuid, p_ok boolean, p_ref text, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare t dispute_execution_tasks; v_open int;
begin
  select * into t from dispute_execution_tasks where id = p_task for update;
  if not found or t.status <> 'executing' then raise exception 'Task is not running.'; end if;
  if p_ok then
    update dispute_execution_tasks set status = 'succeeded', executed_at = now(), provider_ref = p_ref, failure_reason = null, updated_at = now() where id = p_task;
    insert into dispute_events (dispute_id, kind, detail) values (t.dispute_id, 'task_succeeded', jsonb_build_object('task', p_task, 'ref', p_ref));
    select count(*) into v_open from dispute_execution_tasks where dispute_id = t.dispute_id and status <> 'succeeded' and status <> 'cancelled';
    if v_open = 0 then
      update dispute_proposals set status = 'executed' where id = t.source_id and t.source_type = 'proposal';
      update disputes set status = 'resolved', resolved_at = now(), updated_at = now() where id = t.dispute_id and status in ('executing','decided','accepted');
      insert into dispute_events (dispute_id, kind, detail) values (t.dispute_id, 'status', jsonb_build_object('to', 'resolved'));
      perform _dispute_notify_parties(t.dispute_id, 'dispute_resolved', 'Your dispute is resolved', 'The agreed outcome has been carried out.');
    end if;
  else
    -- A refusal or error from the ledger/provider is recorded as a failure and escalated; it is never shown as done.
    update dispute_execution_tasks set status = 'failed', failure_reason = left(coalesce(p_reason, 'Unknown failure'), 500), updated_at = now() where id = p_task;
    insert into dispute_events (dispute_id, kind, detail) values (t.dispute_id, 'task_failed', jsonb_build_object('task', p_task, 'reason', left(coalesce(p_reason, ''), 500)));
  end if;
end $$;
revoke all on function dispute_task_begin(uuid) from public, anon, authenticated;
revoke all on function dispute_task_finish(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function dispute_task_begin(uuid) to service_role;
grant execute on function dispute_task_finish(uuid, boolean, text, text) to service_role;

-- Manual (non-money) actions are confirmed by the mediator once the parties have done them.
create or replace function dispute_confirm_manual_close(p_dispute uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_d disputes;
begin
  v_d := _assert_mediator(p_dispute);
  if v_d.status not in ('executing','accepted','decided') then raise exception 'Nothing is waiting to be confirmed.'; end if;
  if exists (select 1 from dispute_execution_tasks where dispute_id = p_dispute and status not in ('succeeded','cancelled')) then raise exception 'Payment tasks are still open.' using errcode = 'check_violation'; end if;
  update disputes set resolution_summary = p_note where id = p_dispute;
  if v_d.status = 'accepted' then perform _dispute_set_status(p_dispute, 'resolved');
  elsif v_d.status in ('executing','decided') then perform _dispute_set_status(p_dispute, 'resolved'); end if;
end $$;
grant execute on function dispute_confirm_manual_close(uuid, text) to authenticated;

-- ---- Reads --------------------------------------------------------------------------------------------------------------
create or replace function dispute_list_mine() returns table (id uuid, ref text, subject_type text, subject_id uuid, category text, status text, created_at timestamptz, updated_at timestamptz, party_role text, needs_my_response boolean)
language sql stable security definer set search_path = public as $$
  select d.id, d.ref, d.subject_type, d.subject_id, d.category, d.status, d.created_at, d.updated_at, p.party_role,
    (exists (select 1 from dispute_proposals pr where pr.dispute_id = d.id and pr.status = 'published' and auth.uid() = any(pr.required_parties) and not exists (select 1 from dispute_proposal_responses r where r.proposal_id = pr.id and r.user_id = auth.uid()))
     or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.asked_of = auth.uid() and i.status in ('open','overdue')))
  from disputes d join dispute_participants p on p.dispute_id = d.id and p.user_id = auth.uid() order by d.updated_at desc
$$;
grant execute on function dispute_list_mine() to authenticated;

create or replace function dispute_list_queue(p_view text default 'investigating', p_limit int default 50, p_offset int default 0)
returns table (id uuid, ref text, subject_type text, category text, status text, urgency text, safety_or_fraud_concern boolean, amount_minor bigint, currency text, mediator_id uuid, mediator_name text, created_at timestamptz, updated_at timestamptz, overdue boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['dispute_mediator','support_lead','finance_operator','jury_coordinator']);
  return query
   select d.id, d.ref, d.subject_type, d.category, d.status, d.urgency, d.safety_or_fraud_concern, d.amount_minor, d.currency, d.mediator_id, m.display_name, d.created_at, d.updated_at,
     (d.status in ('opened','investigating') and d.created_at < now() - interval '3 days')
       or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.status = 'open' and i.due_at < now())
       or exists (select 1 from dispute_proposals p where p.dispute_id = d.id and p.status = 'published' and p.response_deadline < now())
   from disputes d left join profiles m on m.id = d.mediator_id
   where case p_view
     when 'unassigned' then d.mediator_id is null and d.status = 'opened'
     when 'investigating' then d.status in ('opened','investigating')
     when 'awaiting_responses' then d.status = 'proposal_out' or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.status = 'open')
     when 'proposals' then d.status = 'proposal_out'
     when 'rejected' then d.status = 'escalated' or exists (select 1 from dispute_proposals p where p.dispute_id = d.id and p.status = 'rejected' and d.status not in ('resolved','closed'))
     when 'jury' then d.status in ('escalated','jury_voting','decided','appealed')
     when 'awaiting_execution' then d.status in ('accepted','executing','decided')
     when 'closed' then d.status in ('resolved','withdrawn','closed')
     when 'overdue' then (d.status in ('opened','investigating') and d.created_at < now() - interval '3 days') or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.status = 'open' and i.due_at < now()) or exists (select 1 from dispute_proposals p where p.dispute_id = d.id and p.status = 'published' and p.response_deadline < now())
     when 'high_risk' then (d.safety_or_fraud_concern or d.category = 'suspected_fraud' or d.urgency = 'high') and d.status not in ('resolved','withdrawn','closed')
     else true end
   order by d.safety_or_fraud_concern desc, d.urgency desc, d.created_at
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
grant execute on function dispute_list_queue(text, int, int) to authenticated;

-- One door for everything a case contains, trimmed to who is asking.
create or replace function dispute_case(p_dispute uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_party boolean; v_mediator boolean; v_staff boolean; v_ext boolean := false; r jsonb;
begin
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  v_party := _dispute_party(p_dispute);
  v_mediator := staff_has_role('dispute_mediator');
  v_staff := v_mediator or staff_has_role('finance_operator') or staff_has_role('jury_coordinator') or staff_has_role('support_lead');
  if to_regclass('public.dispute_external_reviewers') is not null then
    execute 'select exists (select 1 from dispute_external_reviewers where dispute_id = $1 and user_id = $2 and revoked_at is null and access_expires_at > now() and all_parties_consented)' into v_ext using p_dispute, auth.uid();
  end if;
  if not (v_party or v_staff or v_ext) then raise exception 'You don''t have access to this dispute.' using errcode = 'insufficient_privilege'; end if;
  if v_staff and not v_party then perform log_sensitive_access('view_case_bundle', v_d.subject_type, v_d.subject_id, p_dispute, 'Case review'); end if;
  select jsonb_build_object(
    'dispute', to_jsonb(v_d),
    'participants', (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'party_role', p.party_role, 'name', case when v_party or v_mediator then pr.display_name else null end)), '[]') from dispute_participants p join profiles pr on pr.id = p.user_id where p.dispute_id = p_dispute),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('seq', e.seq, 'kind', e.kind, 'detail', e.detail, 'actor_id', e.actor_id, 'created_at', e.created_at) order by e.seq), '[]') from dispute_events e where e.dispute_id = p_dispute and (v_staff or e.kind not like 'internal%')),
    'evidence', (select coalesce(jsonb_agg(jsonb_build_object('id', ev.id, 'kind', ev.kind, 'author_id', ev.author_id, 'body', ev.body, 'attachments', ev.attachments, 'created_at', ev.created_at) order by ev.created_at), '[]') from dispute_evidence ev where ev.dispute_id = p_dispute and (v_mediator or ev.kind <> 'mediator_note') and (v_party or v_mediator)),
    'bundle', (select coalesce(jsonb_agg(b.evidence_id), '[]') from dispute_bundle_items b where b.dispute_id = p_dispute),
    'info_requests', (select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at), '[]') from dispute_info_requests i where i.dispute_id = p_dispute and (v_mediator or i.asked_of = auth.uid() or v_party)),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'author_id', m.author_id, 'author_kind', m.author_kind, 'body', m.body, 'created_at', m.created_at) order by m.created_at), '[]') from dispute_messages m where m.dispute_id = p_dispute and (v_party or v_mediator)),
    'restrictions', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from dispute_chat_restrictions x where x.dispute_id = p_dispute),
    'proposals', (select coalesce(jsonb_agg(to_jsonb(pp) || jsonb_build_object('responses', (select coalesce(jsonb_agg(jsonb_build_object('user_id', rr.user_id, 'decision', rr.decision, 'reason', rr.reason, 'created_at', rr.created_at)), '[]') from dispute_proposal_responses rr where rr.proposal_id = pp.id)) order by pp.version), '[]') from dispute_proposals pp where pp.dispute_id = p_dispute and (v_mediator or pp.status <> 'draft') and (v_party or v_mediator or v_staff)),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'status', t.status, 'amount_minor', t.amount_minor, 'currency', t.currency, 'failure_reason', t.failure_reason, 'needs_second_approval', t.needs_second_approval, 'approved_by', case when v_staff then t.approved_by end, 'created_at', t.created_at) order by t.created_at), '[]') from dispute_execution_tasks t where t.dispute_id = p_dispute),
    'my', jsonb_build_object('user_id', auth.uid(), 'is_party', v_party, 'is_mediator', v_mediator and v_d.mediator_id = auth.uid(), 'is_staff', v_staff)
  ) into r;
  return r;
end $$;
grant execute on function dispute_case(uuid) to authenticated;

-- Hash chain check: true when no event was altered or removed.
create or replace function dispute_verify_chain(p_dispute uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
declare e record; v_prev text := null; v_expected text; v_seq bigint := 0;
begin
  perform assert_staff(array['dispute_mediator','support_lead','jury_coordinator','finance_operator']);
  for e in select * from dispute_events where dispute_id = p_dispute order by seq loop
    v_seq := v_seq + 1;
    if e.seq <> v_seq or e.prev_hash is distinct from v_prev then return false; end if;
    v_expected := encode(sha256(convert_to(coalesce(v_prev, '') || '|' || e.dispute_id::text || '|' || e.seq::text || '|' || e.kind || '|' || coalesce(e.actor_id::text, '') || '|' || e.detail::text || '|' || e.created_at::text, 'UTF8')), 'hex');
    if v_expected <> e.hash then return false; end if;
    v_prev := e.hash;
  end loop;
  return true;
end $$;
grant execute on function dispute_verify_chain(uuid) to authenticated;

do $$ declare t text; begin
  foreach t in array array['disputes','dispute_events','dispute_messages','dispute_proposals','dispute_proposal_responses','dispute_execution_tasks'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

-- ==== 0047_jury_adjudication.sql
-- 0047: community jury and external adjudication. Eligibility is rules-based, selection is random and verifiable, ballots are secret,
-- and a decision is binding only if every party has accepted the adjudication terms. A decision never pays anyone by itself:
-- it creates execution tasks that finance staff approve (after the appeal window).

create table if not exists jury_policy (
  id boolean primary key default true check (id),
  panel_size int not null default 5 check (panel_size between 3 and 15 and panel_size % 2 = 1),
  quorum int not null default 3 check (quorum >= 1),
  threshold_bps int not null default 5001 check (threshold_bps between 5001 and 10000),   -- share of non-abstaining votes the leading option needs
  voting_window_hours int not null default 72 check (voting_window_hours between 1 and 720),
  min_account_age_days int not null default 90,
  min_completed_transactions int not null default 3,
  require_verified boolean not null default true,
  require_same_country boolean not null default false,
  max_active_assignments int not null default 3,
  max_replacements int not null default 6,
  appeal_window_hours int not null default 48,
  max_appeals int not null default 1,
  reward_enabled boolean not null default false,      -- reserved; no payment is implemented. Must never depend on which side wins.
  check (quorum <= panel_size)
);
insert into jury_policy default values on conflict do nothing;
alter table jury_policy enable row level security;
create policy jury_policy_read on jury_policy for select using (auth.uid() is not null);

-- Account-level risk flags set by staff (fraud findings etc.); any active flag makes a person ineligible to judge.
create table if not exists user_risk_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('fraud_finding','collusion_suspected','abuse','other')),
  note text not null,
  active boolean not null default true,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);
alter table user_risk_flags enable row level security;
create policy user_risk_flags_admin on user_risk_flags for select using (caller_is_platform_admin());

create table if not exists jury_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  opted_in boolean not null default false,
  confidentiality_agreed_at timestamptz,
  languages text[] not null default '{}',
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);
alter table jury_profiles enable row level security;
create policy jury_profiles_own on jury_profiles for select using (user_id = auth.uid());

create table if not exists jury_panels (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  round int not null default 1,
  status text not null default 'forming' check (status in ('forming','voting','decided','inconclusive','cancelled')),
  binding boolean not null,
  policy jsonb not null,
  options jsonb not null,                    -- [{id, label, seller_bps}]
  selection_method text not null default 'random_hash_ranking_v1',
  selection_seed text not null,
  seed_commitment text not null,
  replacements_used int not null default 0,
  opens_at timestamptz, closes_at timestamptz,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (dispute_id, round)
);
create table if not exists jury_assignments (
  id uuid primary key default gen_random_uuid(),
  panel_id uuid not null references jury_panels(id) on delete cascade,
  juror_id uuid not null references profiles(id),
  alias text not null,
  status text not null default 'invited' check (status in ('invited','accepted','declined','recused','replaced','voted')),
  conflict_note text,
  invited_at timestamptz not null default now(),
  responded_at timestamptz,
  voted_at timestamptz,
  unique (panel_id, juror_id)
);
create index if not exists jury_assignments_juror_idx on jury_assignments(juror_id, status);
create table if not exists jury_votes (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique references jury_assignments(id) on delete cascade,
  panel_id uuid not null references jury_panels(id) on delete cascade,
  option_id text,                 -- null = abstain
  reasoning text check (reasoning is null or char_length(reasoning) <= 2000),
  cast_at timestamptz not null default now()
);
create trigger jury_votes_append_only before update or delete on jury_votes for each row execute function block_ledger_mutation();
create table if not exists jury_deliberation_messages (
  id uuid primary key default gen_random_uuid(),
  panel_id uuid not null references jury_panels(id) on delete cascade,
  assignment_id uuid not null references jury_assignments(id),
  body text not null check (char_length(trim(body)) between 1 and 1500),
  created_at timestamptz not null default now()
);
create trigger jury_deliberation_append_only before update or delete on jury_deliberation_messages for each row execute function block_ledger_mutation();
create table if not exists jury_decisions (
  id uuid primary key default gen_random_uuid(),
  panel_id uuid not null unique references jury_panels(id) on delete cascade,
  dispute_id uuid not null references disputes(id) on delete cascade,
  option_id text not null,
  option_label text not null,
  seller_bps int check (seller_bps between 0 and 10000),
  tally jsonb not null,
  statement text not null,
  excerpts jsonb not null default '[]',
  binding boolean not null,
  seed_revealed text not null,
  published_at timestamptz not null default now(),
  appeal_deadline timestamptz not null
);
create trigger jury_decisions_append_only before update or delete on jury_decisions for each row execute function block_ledger_mutation();
create table if not exists jury_appeals (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references jury_decisions(id) on delete cascade,
  dispute_id uuid not null references disputes(id) on delete cascade,
  filed_by uuid not null references profiles(id),
  grounds text not null check (grounds in ('procedural_error','new_evidence','juror_conflict','legal_exception')),
  statement text not null check (char_length(trim(statement)) >= 20),
  status text not null default 'filed' check (status in ('filed','accepted','denied')),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create table if not exists dispute_external_reviewers (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  user_id uuid not null references profiles(id),
  reviewer_kind text not null check (reviewer_kind in ('independent_mediator','logistics_specialist','technical_expert','commercial_specialist','other')),
  cost_bearer text not null check (cost_bearer in ('platform','claimant','respondent','split')),
  requested_by uuid not null references profiles(id),
  approved_by uuid references profiles(id),
  consents jsonb not null default '{}',          -- {user_id: true|false}
  all_parties_consented boolean not null default false,
  access_expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (dispute_id, user_id)
);
alter table jury_panels enable row level security; alter table jury_assignments enable row level security; alter table jury_votes enable row level security;
alter table jury_deliberation_messages enable row level security; alter table jury_decisions enable row level security; alter table jury_appeals enable row level security;
alter table dispute_external_reviewers enable row level security;
-- A juror reads only their own assignment and their own vote. Nobody can read other ballots while voting is open.
create policy jury_assignments_own on jury_assignments for select using (juror_id = auth.uid());
create policy jury_votes_own on jury_votes for select using (exists (select 1 from jury_assignments a where a.id = assignment_id and a.juror_id = auth.uid()));
create policy jury_panels_staff on jury_panels for select using (staff_has_role('jury_coordinator'));
create policy jury_decisions_party on jury_decisions for select using (_dispute_party(dispute_id) or staff_has_any_role(array['jury_coordinator','dispute_mediator','finance_operator']));
create policy jury_appeals_party on jury_appeals for select using (_dispute_party(dispute_id) or staff_has_role('jury_coordinator'));
create policy external_reviewers_party on dispute_external_reviewers for select using (_dispute_party(dispute_id) or user_id = auth.uid() or staff_has_any_role(array['jury_coordinator','dispute_mediator']));

-- ---- Eligibility ---------------------------------------------------------------------------------------------------
-- Returns the reasons a person cannot judge this dispute. An empty list means eligible.
create or replace function jury_ineligibility(p_user uuid, p_dispute uuid) returns text[] language plpgsql stable security definer set search_path = public as $$
declare v_d disputes; v_pol jury_policy; v_prof profiles; v_jp jury_profiles; r text[] := '{}'; v_done int; v_active int;
begin
  select * into v_d from disputes where id = p_dispute; select * into v_pol from jury_policy;
  select * into v_prof from profiles where id = p_user; select * into v_jp from jury_profiles where user_id = p_user;
  if v_prof.id is null then return array['unknown_person']; end if;
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_user) then r := r || 'party_to_dispute'::text; end if;
  if exists (select 1 from staff_members where user_id = p_user and active) then r := r || 'staff_member'::text; end if;
  if not coalesce(v_jp.opted_in, false) then r := r || 'not_opted_in'::text; end if;
  if v_jp.confidentiality_agreed_at is null then r := r || 'no_confidentiality_agreement'::text; end if;
  if v_pol.require_verified and v_prof.verification_status <> 'verified' then r := r || 'not_verified'::text; end if;
  if v_prof.created_at > now() - make_interval(days => v_pol.min_account_age_days) then r := r || 'account_too_new'::text; end if;
  select count(*) into v_done from orders o where o.status in ('SETTLED','CLOSED','RESOLVED') and p_user in (o.buyer_id, o.seller_id, o.agent_id);
  if v_done < v_pol.min_completed_transactions then r := r || 'too_few_completed_transactions'::text; end if;
  if exists (select 1 from user_risk_flags where user_id = p_user and active) then r := r || 'risk_flag'::text; end if;
  -- Conflict of interest: dealt with any party in the last year, or shares a phone number with one.
  if exists (select 1 from orders o join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (o.buyer_id, o.seller_id, o.agent_id) where p_user in (o.buyer_id, o.seller_id, o.agent_id) and o.created_at > now() - interval '365 days')
     or exists (select 1 from sourcing_requests sr join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (sr.client_id, sr.sourcer_id) where p_user in (sr.client_id, sr.sourcer_id) and sr.created_at > now() - interval '365 days') then
    r := r || 'recent_dealings_with_party'::text;
  end if;
  if v_prof.phone is not null and exists (select 1 from dispute_participants dp join profiles pp on pp.id = dp.user_id where dp.dispute_id = p_dispute and pp.phone = v_prof.phone) then r := r || 'shared_contact_with_party'::text; end if;
  if v_pol.require_same_country and not exists (select 1 from dispute_participants dp join profiles pp on pp.id = dp.user_id where dp.dispute_id = p_dispute and pp.country = coalesce(v_jp.country, v_prof.country)) then r := r || 'country_mismatch'::text; end if;
  select count(*) into v_active from jury_assignments a join jury_panels p on p.id = a.panel_id where a.juror_id = p_user and a.status in ('invited','accepted') and p.status in ('forming','voting');
  if v_active >= v_pol.max_active_assignments then r := r || 'too_many_active_cases'::text; end if;
  if exists (select 1 from jury_assignments a join jury_panels p on p.id = a.panel_id where p.dispute_id = p_dispute and a.juror_id = p_user and a.status in ('recused','declined','replaced')) then r := r || 'previously_removed_from_case'::text; end if;
  return r;
end $$;
revoke all on function jury_ineligibility(uuid, uuid) from public, anon, authenticated;
grant execute on function jury_ineligibility(uuid, uuid) to service_role;

create or replace function jury_opt_in(p_languages text[], p_country text, p_agree boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if not coalesce(p_agree, false) then raise exception 'You must agree to keep case details confidential.'; end if;
  insert into jury_profiles (user_id, opted_in, confidentiality_agreed_at, languages, country) values (auth.uid(), true, now(), coalesce(p_languages, '{}'), p_country)
  on conflict (user_id) do update set opted_in = true, confidentiality_agreed_at = coalesce(jury_profiles.confidentiality_agreed_at, now()), languages = excluded.languages, country = excluded.country, updated_at = now();
end $$;
grant execute on function jury_opt_in(text[], text, boolean) to authenticated;
create or replace function jury_opt_out() returns void language sql security definer set search_path = public as $$
  update jury_profiles set opted_in = false, updated_at = now() where user_id = auth.uid()
$$;
grant execute on function jury_opt_out() to authenticated;
create or replace function jury_my_profile() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select to_jsonb(j) from jury_profiles j where user_id = auth.uid()), jsonb_build_object('opted_in', false))
$$;
grant execute on function jury_my_profile() to authenticated;

-- ---- Panel formation ---------------------------------------------------------------------------------------------------
create or replace function _jury_pick(p_panel uuid, p_dispute uuid, p_seed text, p_count int) returns int language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_alias int; v_phones text[];
begin
  select coalesce(array_agg(pr.phone) filter (where pr.phone is not null), '{}') into v_phones from jury_assignments a join profiles pr on pr.id = a.juror_id where a.panel_id = p_panel and a.status in ('invited','accepted');
  select count(*) into v_alias from jury_assignments where panel_id = p_panel;
  for r in select j.user_id, pr.phone from jury_profiles j join profiles pr on pr.id = j.user_id where j.opted_in order by encode(sha256(convert_to(p_seed || ':' || j.user_id::text, 'UTF8')), 'hex') loop
    exit when v_n >= p_count;
    if exists (select 1 from jury_assignments where panel_id = p_panel and juror_id = r.user_id) then continue; end if;
    if cardinality(jury_ineligibility(r.user_id, p_dispute)) > 0 then continue; end if;
    if r.phone is not null and r.phone = any(v_phones) then continue; end if;      -- anti-Sybil: one person per phone on a panel
    v_alias := v_alias + 1;
    insert into jury_assignments (panel_id, juror_id, alias) values (p_panel, r.user_id, 'Juror ' || v_alias);
    if r.phone is not null then v_phones := v_phones || r.phone; end if;
    perform _notify(r.user_id, 'jury_invitation', 'You were selected for jury service', 'Open Jury in your account to review the invitation. You can decline or declare a conflict.');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function _jury_pick(uuid, uuid, text, int) from public, anon, authenticated;

-- Coordinators form panels; parties never choose jurors. The seed is committed (hash) at formation and revealed with the decision.
create or replace function jury_form_panel(p_dispute uuid, p_options jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_pol jury_policy; v_seed text; v_id uuid; v_round int; v_binding boolean; v_got int; o jsonb; v_prev_appeal boolean;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into v_d from disputes where id = p_dispute for update;
  if not found then raise exception 'Dispute not found.'; end if;
  if v_d.status not in ('escalated','appealed') then raise exception 'A jury can only be formed for an escalated dispute (this one is %).', v_d.status using errcode = 'check_violation'; end if;
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = auth.uid()) then raise exception 'You can''t coordinate a jury for a dispute you take part in.' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) < 2 then raise exception 'A ballot needs at least two options.'; end if;
  for o in select * from jsonb_array_elements(p_options) loop
    if (o->>'id') is null or (o->>'label') is null or (o->>'seller_bps') is null or (o->>'seller_bps')::int not between 0 and 10000 then raise exception 'Each option needs an id, a label and a seller share between 0 and 10000.'; end if;
  end loop;
  if exists (select 1 from jury_panels where dispute_id = p_dispute and status in ('forming','voting')) then raise exception 'A panel is already active for this dispute.'; end if;
  select * into v_pol from jury_policy;
  select coalesce(max(round), 0) + 1 into v_round from jury_panels where dispute_id = p_dispute;
  -- Binding only if every party agreed to the adjudication terms; otherwise the outcome is a recommendation.
  select bool_and(has_accepted_current_adjudication_terms(user_id)) into v_binding from dispute_participants where dispute_id = p_dispute;
  v_seed := encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text || p_dispute::text, 'UTF8')), 'hex');
  insert into jury_panels (dispute_id, round, binding, policy, options, selection_seed, seed_commitment, created_by)
  values (p_dispute, v_round, coalesce(v_binding, false), to_jsonb(v_pol), p_options, v_seed, encode(sha256(convert_to(v_seed, 'UTF8')), 'hex'), auth.uid()) returning id into v_id;
  v_got := _jury_pick(v_id, p_dispute, v_seed, v_pol.panel_size);
  if v_got < v_pol.panel_size then
    update jury_panels set status = 'cancelled' where id = v_id;
    perform _dispute_log(p_dispute, 'jury_unavailable', jsonb_build_object('wanted', v_pol.panel_size, 'found', v_got));
    raise exception 'Only % eligible people could be invited (% needed). Add external adjudication or wait for more eligible jurors.', v_got, v_pol.panel_size using errcode = 'check_violation';
  end if;
  perform _dispute_log(p_dispute, 'jury_formed', jsonb_build_object('panel', v_id, 'round', v_round, 'binding', coalesce(v_binding, false), 'seed_commitment', encode(sha256(convert_to(v_seed, 'UTF8')), 'hex')));
  perform _dispute_notify_parties(p_dispute, 'jury_formed', 'A community panel is being formed (' || v_d.ref || ')', 'Panel members are chosen by rule, not by either side. You will be told when voting opens.');
  return v_id;
end $$;
grant execute on function jury_form_panel(uuid, jsonb) to authenticated;

create or replace function jury_respond_invitation(p_assignment uuid, p_response text, p_note text default null) returns text language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels; v_accepted int; v_need int; v_got int;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid() for update;
  if not found then raise exception 'Invitation not found.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id for update;
  if a.status <> 'invited' or pn.status <> 'forming' then raise exception 'This invitation can no longer be answered.' using errcode = 'check_violation'; end if;
  if p_response = 'accept' then
    if cardinality(array_remove(jury_ineligibility(auth.uid(), pn.dispute_id), 'too_many_active_cases')) > 0 then raise exception 'You are no longer eligible for this case.' using errcode = 'check_violation'; end if;
    update jury_assignments set status = 'accepted', responded_at = now() where id = p_assignment;
  elsif p_response in ('decline','recuse') then
    if p_response = 'recuse' and char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Describe the conflict.'; end if;
    update jury_assignments set status = case when p_response = 'recuse' then 'recused' else 'declined' end, responded_at = now(), conflict_note = p_note where id = p_assignment;
    if pn.replacements_used < (pn.policy->>'max_replacements')::int then
      update jury_panels set replacements_used = replacements_used + 1 where id = pn.id;
      v_got := _jury_pick(pn.id, pn.dispute_id, pn.selection_seed || ':r' || (pn.replacements_used + 1), 1);
    end if;
    -- Not enough people left (and no one eligible to replace them): stop, so the case can go to an outside specialist.
    if (select count(*) from jury_assignments where panel_id = pn.id and status in ('invited','accepted')) < (pn.policy->>'panel_size')::int then
      update jury_panels set status = 'cancelled' where id = pn.id;
      perform _dispute_log(pn.dispute_id, 'jury_unavailable', jsonb_build_object('panel', pn.id));
      return 'panel_cancelled';
    end if;
  else raise exception 'Answer accept, decline or recuse.'; end if;
  select count(*) into v_accepted from jury_assignments where panel_id = pn.id and status = 'accepted';
  v_need := (pn.policy->>'panel_size')::int;
  if v_accepted >= v_need then
    update jury_panels set status = 'voting', opens_at = now(), closes_at = now() + make_interval(hours => (pn.policy->>'voting_window_hours')::int) where id = pn.id;
    perform _dispute_set_status(pn.dispute_id, 'jury_voting');
    perform _dispute_log(pn.dispute_id, 'jury_voting_opened', jsonb_build_object('panel', pn.id));
    perform _dispute_notify_parties(pn.dispute_id, 'jury_voting_opened', 'Jury voting has started', 'The panel has until the deadline to vote. You will be told the result.');
    return 'voting_opened';
  end if;
  return p_response;
end $$;
grant execute on function jury_respond_invitation(uuid, text, text) to authenticated;

-- ---- What a juror sees ---------------------------------------------------------------------------------------------------
create or replace function jury_my_assignments() returns table (assignment_id uuid, panel_id uuid, dispute_ref text, status text, panel_status text, alias text, closes_at timestamptz, has_voted boolean)
language sql stable security definer set search_path = public as $$
  select a.id, a.panel_id, d.ref, a.status, p.status, a.alias, p.closes_at, exists (select 1 from jury_votes v where v.assignment_id = a.id)
  from jury_assignments a join jury_panels p on p.id = a.panel_id join disputes d on d.id = p.dispute_id where a.juror_id = auth.uid() order by a.invited_at desc
$$;
grant execute on function jury_my_assignments() to authenticated;

-- A masked case file: roles instead of names, the curated bundle instead of the whole record, no identity, banking or verification data.
create or replace function jury_case_file(p_assignment uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels; d disputes; r jsonb;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid();
  if not found then raise exception 'Not found.' using errcode = 'insufficient_privilege'; end if;
  if a.status not in ('invited','accepted','voted') then raise exception 'You are no longer on this panel.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id; select * into d from disputes where id = pn.dispute_id;
  perform log_sensitive_access('view_case_bundle', d.subject_type, d.subject_id, d.id, 'Jury service');
  select jsonb_build_object(
    'assignment', jsonb_build_object('id', a.id, 'alias', a.alias, 'status', a.status),
    'panel', jsonb_build_object('id', pn.id, 'status', pn.status, 'closes_at', pn.closes_at, 'binding', pn.binding, 'options', pn.options, 'quorum', pn.policy->'quorum', 'threshold_bps', pn.policy->'threshold_bps', 'seed_commitment', pn.seed_commitment),
    'case', jsonb_build_object('ref', d.ref, 'category', d.category, 'summary', d.description, 'requested_outcome', d.requested_outcome, 'amount_minor', d.amount_minor, 'currency', d.currency, 'subject_type', d.subject_type),
    'parties', (select coalesce(jsonb_agg(jsonb_build_object('role', p.party_role)), '[]') from dispute_participants p where p.dispute_id = d.id),
    'bundle', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'from_role', (select pp.party_role from dispute_participants pp where pp.dispute_id = d.id and pp.user_id = e.author_id), 'body', e.body, 'attachments', e.attachments, 'created_at', e.created_at) order by e.created_at), '[]')
               from dispute_bundle_items b join dispute_evidence e on e.id = b.evidence_id where b.dispute_id = d.id),
    'mediator_report', (select coalesce(jsonb_agg(jsonb_build_object('version', pp.version, 'summary', pp.summary, 'findings', pp.findings, 'facts', pp.established_facts, 'outcome_kind', pp.outcome_kind, 'seller_bps', pp.seller_bps, 'status', pp.status,
               'rejections', (select coalesce(jsonb_agg(jsonb_build_object('role', (select dp2.party_role from dispute_participants dp2 where dp2.dispute_id = d.id and dp2.user_id = rr.user_id), 'reason', rr.reason)), '[]') from dispute_proposal_responses rr where rr.proposal_id = pp.id and rr.decision = 'reject')) order by pp.version), '[]')
               from dispute_proposals pp where pp.dispute_id = d.id and pp.status <> 'draft'),
    'rules', jsonb_build_object('how_it_works', 'You vote for one option on the ballot or abstain. The leading option must reach the threshold among non-abstaining votes and the panel must reach quorum, otherwise no decision is made. Votes are secret. Decide only on what is in this file.'),
    'my_vote', (select jsonb_build_object('option_id', v.option_id, 'reasoning', v.reasoning, 'cast_at', v.cast_at) from jury_votes v where v.assignment_id = a.id),
    'deliberation', (select coalesce(jsonb_agg(jsonb_build_object('alias', x.alias, 'body', m.body, 'created_at', m.created_at) order by m.created_at), '[]') from jury_deliberation_messages m join jury_assignments x on x.id = m.assignment_id where m.panel_id = pn.id)
  ) into r;
  return r;
end $$;
grant execute on function jury_case_file(uuid) to authenticated;

create or replace function jury_post_deliberation(p_assignment uuid, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid();
  if not found or a.status not in ('accepted','voted') then raise exception 'Not allowed.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id;
  if pn.status <> 'voting' then raise exception 'Deliberation is open only while voting is open.' using errcode = 'check_violation'; end if;
  insert into jury_deliberation_messages (panel_id, assignment_id, body) values (pn.id, a.id, p_body);
end $$;
grant execute on function jury_post_deliberation(uuid, text) to authenticated;

-- ---- Voting ------------------------------------------------------------------------------------------------------------------
create or replace function jury_cast_vote(p_assignment uuid, p_option text, p_reasoning text default null) returns void language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid() for update;
  if not found then raise exception 'Not found.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id for update;
  if a.status <> 'accepted' then raise exception 'You can only vote after accepting, and only once.' using errcode = 'check_violation'; end if;
  if pn.status <> 'voting' or pn.closes_at < now() then raise exception 'Voting is closed.' using errcode = 'check_violation'; end if;
  if p_option is not null and not exists (select 1 from jsonb_array_elements(pn.options) o where o->>'id' = p_option) then raise exception 'That is not an option on this ballot.'; end if;
  if p_option is not null and char_length(trim(coalesce(p_reasoning, ''))) < 10 then raise exception 'Give a short reason for your vote (at least 10 characters).'; end if;
  insert into jury_votes (assignment_id, panel_id, option_id, reasoning) values (a.id, pn.id, p_option, p_reasoning);
  update jury_assignments set status = 'voted', voted_at = now() where id = a.id;
end $$;
grant execute on function jury_cast_vote(uuid, text, text) to authenticated;

-- Count the ballots once the window has closed or everyone has voted. Pure counting: the outcome is whatever the rules give.
create or replace function jury_close_panel(p_panel uuid, p_statement text) returns text language plpgsql security definer set search_path = public as $$
declare pn jury_panels; v_voted int; v_accepted int; v_abstain int; v_cast int; v_total int; v_lead text; v_lead_n int := 0; v_second_n int := 0; v_opt jsonb; v_tally jsonb; v_quorum int; v_thr int; v_dec uuid; v_pol jury_policy; v_tasks int; v_exc jsonb; v_appeal timestamptz;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into pn from jury_panels where id = p_panel for update;
  if not found or pn.status <> 'voting' then raise exception 'This panel is not voting.' using errcode = 'check_violation'; end if;
  select count(*) into v_accepted from jury_assignments where panel_id = p_panel and status in ('accepted','voted');
  select count(*) into v_voted from jury_votes where panel_id = p_panel;
  if pn.closes_at > now() and v_voted < v_accepted then raise exception 'Voting is still open until % and not everyone has voted.', pn.closes_at using errcode = 'check_violation'; end if;
  v_quorum := (pn.policy->>'quorum')::int; v_thr := (pn.policy->>'threshold_bps')::int;
  select count(*) filter (where option_id is null), count(*) into v_abstain, v_cast from jury_votes where panel_id = p_panel;
  v_total := v_cast - v_abstain;
  select jsonb_object_agg(o->>'id', coalesce((select count(*) from jury_votes v where v.panel_id = p_panel and v.option_id = o->>'id'), 0)) into v_tally from jsonb_array_elements(pn.options) o;
  select key, value::int into v_lead, v_lead_n from jsonb_each_text(v_tally) order by value::int desc, key limit 1;
  select coalesce(max(value::int), 0) into v_second_n from (select value from jsonb_each_text(v_tally) order by value::int desc offset 1) s;
  v_tally := jsonb_build_object('counts', v_tally, 'abstain', v_abstain, 'cast', v_cast, 'quorum', v_quorum, 'quorum_met', v_cast >= v_quorum, 'threshold_bps', v_thr);
  -- No decision without quorum, a clear leader (no tie) and the threshold among non-abstaining votes.
  if v_cast < v_quorum or v_total = 0 or v_lead_n = v_second_n or (v_lead_n * 10000 / v_total) < v_thr then
    update jury_panels set status = 'inconclusive', decided_at = now() where id = p_panel;
    perform _dispute_set_status(pn.dispute_id, 'escalated');
    perform _dispute_log(pn.dispute_id, 'jury_inconclusive', jsonb_build_object('panel', p_panel, 'tally', v_tally, 'seed', pn.selection_seed));
    perform _dispute_notify_parties(pn.dispute_id, 'jury_inconclusive', 'The panel could not reach a decision', 'No decision was made. The case will be handled by the next step in the process.');
    return 'inconclusive';
  end if;
  if char_length(trim(coalesce(p_statement, ''))) < 20 then raise exception 'Write a decision statement (at least 20 characters).'; end if;
  select o into v_opt from jsonb_array_elements(pn.options) o where o->>'id' = v_lead;
  select * into v_pol from jury_policy;
  v_appeal := now() + make_interval(hours => (pn.policy->>'appeal_window_hours')::int);
  select coalesce(jsonb_agg(excerpt), '[]') into v_exc from (select jsonb_build_object('reasoning', v.reasoning) as excerpt from jury_votes v where v.panel_id = p_panel and v.option_id = v_lead and v.reasoning is not null order by v.cast_at limit 5) x;
  insert into jury_decisions (panel_id, dispute_id, option_id, option_label, seller_bps, tally, statement, excerpts, binding, seed_revealed, appeal_deadline)
  values (p_panel, pn.dispute_id, v_lead, v_opt->>'label', (v_opt->>'seller_bps')::int, v_tally, p_statement, v_exc, pn.binding, pn.selection_seed, v_appeal) returning id into v_dec;
  update jury_panels set status = 'decided', decided_at = now() where id = p_panel;
  perform _dispute_set_status(pn.dispute_id, 'decided');
  update disputes set outcome_kind = 'jury' where id = pn.dispute_id;
  perform _dispute_log(pn.dispute_id, 'jury_decided', jsonb_build_object('panel', p_panel, 'decision', v_dec, 'tally', v_tally, 'binding', pn.binding, 'seed', pn.selection_seed));
  if pn.binding then
    v_tasks := _dispute_create_tasks(pn.dispute_id, 'jury_decision', v_dec, case (v_opt->>'seller_bps')::int when 10000 then 'release_to_seller' when 0 then 'refund_buyer' else 'split' end, (v_opt->>'seller_bps')::int, p_statement);
    update dispute_execution_tasks set not_before = v_appeal where source_id = v_dec and source_type = 'jury_decision';
  end if;
  perform _dispute_notify_parties(pn.dispute_id, 'jury_decided', 'The panel reached a decision', case when pn.binding then 'Read the decision and reasons. You can appeal until ' || to_char(v_appeal, 'YYYY-MM-DD HH24:MI') || ' UTC on limited grounds.' else 'The panel''s recommendation is available to read. It is not binding because not every party accepted the adjudication terms.' end);
  return 'decided';
end $$;
grant execute on function jury_close_panel(uuid, text) to authenticated;

-- Panel result as the parties may see it: aggregate only; individual ballots stay secret.
create or replace function jury_decision_for_dispute(p_dispute uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (_dispute_party(p_dispute) or staff_has_any_role(array['jury_coordinator','dispute_mediator','finance_operator'])) then raise exception 'You don''t have access to this dispute.' using errcode = 'insufficient_privilege'; end if;
  select jsonb_build_object('decision', to_jsonb(d), 'panel', jsonb_build_object('round', p.round, 'binding', p.binding, 'seed_commitment', p.seed_commitment, 'selection_method', p.selection_method, 'policy', p.policy),
    'appeals', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'grounds', a.grounds, 'status', a.status, 'created_at', a.created_at)), '[]') from jury_appeals a where a.decision_id = d.id))
  into r from jury_decisions d join jury_panels p on p.id = d.panel_id where d.dispute_id = p_dispute order by d.published_at desc limit 1;
  return r;
end $$;
grant execute on function jury_decision_for_dispute(uuid) to authenticated;

-- ---- Appeals ------------------------------------------------------------------------------------------------------------------
create or replace function jury_file_appeal(p_decision uuid, p_grounds text, p_statement text) returns uuid language plpgsql security definer set search_path = public as $$
declare d jury_decisions; v_max int; v_id uuid;
begin
  select * into d from jury_decisions where id = p_decision;
  if not found or not _dispute_party(d.dispute_id) then raise exception 'Decision not found.' using errcode = 'insufficient_privilege'; end if;
  if d.appeal_deadline < now() then raise exception 'The appeal window has closed.' using errcode = 'check_violation'; end if;
  select max_appeals into v_max from jury_policy;
  if (select count(*) from jury_appeals where dispute_id = d.dispute_id) >= v_max then raise exception 'This dispute has used its appeal.' using errcode = 'check_violation'; end if;
  insert into jury_appeals (decision_id, dispute_id, filed_by, grounds, statement) values (p_decision, d.dispute_id, auth.uid(), p_grounds, p_statement) returning id into v_id;
  update dispute_execution_tasks set not_before = 'infinity' where source_id = p_decision and source_type = 'jury_decision' and status in ('pending_approval','approved');
  perform _dispute_set_status(d.dispute_id, 'appealed');
  perform _dispute_log(d.dispute_id, 'appeal_filed', jsonb_build_object('appeal', v_id, 'grounds', p_grounds));
  return v_id;
end $$;
grant execute on function jury_file_appeal(uuid, text, text) to authenticated;

create or replace function jury_review_appeal(p_appeal uuid, p_accept boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare a jury_appeals;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into a from jury_appeals where id = p_appeal for update;
  if not found or a.status <> 'filed' then raise exception 'No pending appeal found.'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 10 then raise exception 'Explain the decision on the appeal.'; end if;
  if exists (select 1 from dispute_participants where dispute_id = a.dispute_id and user_id = auth.uid()) then raise exception 'Conflict of interest.' using errcode = 'insufficient_privilege'; end if;
  update jury_appeals set status = case when p_accept then 'accepted' else 'denied' end, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note where id = p_appeal;
  if p_accept then
    update dispute_execution_tasks set status = 'cancelled', updated_at = now() where source_id = a.decision_id and source_type = 'jury_decision' and status in ('pending_approval','approved');
    perform _dispute_log(a.dispute_id, 'appeal_accepted', jsonb_build_object('appeal', p_appeal));
    -- The dispute stays "appealed" until a new panel is formed (jury_form_panel accepts that state).
  else
    update dispute_execution_tasks set not_before = now() where source_id = a.decision_id and source_type = 'jury_decision' and not_before = 'infinity';
    perform _dispute_set_status(a.dispute_id, 'decided');
    perform _dispute_log(a.dispute_id, 'appeal_denied', jsonb_build_object('appeal', p_appeal));
  end if;
  perform _dispute_notify_parties(a.dispute_id, 'appeal_reviewed', 'Appeal ' || case when p_accept then 'accepted' else 'denied' end, p_note);
end $$;
grant execute on function jury_review_appeal(uuid, boolean, text) to authenticated;

-- After a non-binding recommendation or an inconclusive vote the mediator can start execution only via a normal accepted proposal.
-- A decided dispute whose appeal window ended with no appeal and no tasks to run can be closed out by the coordinator.
create or replace function jury_finalize_without_tasks(p_dispute uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff(array['jury_coordinator']);
  if not exists (select 1 from disputes where id = p_dispute and status = 'decided') then raise exception 'Nothing to finalize.'; end if;
  if exists (select 1 from dispute_execution_tasks where dispute_id = p_dispute and status not in ('succeeded','cancelled')) then raise exception 'Payment tasks are still open.'; end if;
  update disputes set resolution_summary = p_note where id = p_dispute;
  perform _dispute_set_status(p_dispute, 'resolved');
end $$;
grant execute on function jury_finalize_without_tasks(uuid, text) to authenticated;

-- ---- External specialists -----------------------------------------------------------------------------------------------------
-- A mediator requests; every party must consent; a coordinator approves; access is time-limited and limited to the curated bundle.
create or replace function dispute_request_external(p_dispute uuid, p_user uuid, p_kind text, p_cost_bearer text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_consents jsonb := '{}'; r record;
begin
  perform _assert_mediator(p_dispute);
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_user) then raise exception 'A party can''t be the external reviewer.'; end if;
  if exists (select 1 from orders o join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (o.buyer_id, o.seller_id, o.agent_id) where p_user in (o.buyer_id, o.seller_id, o.agent_id))
     or exists (select 1 from sourcing_requests sr join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (sr.client_id, sr.sourcer_id) where p_user in (sr.client_id, sr.sourcer_id)) then
    raise exception 'This person has dealt with a party before; choose someone without a conflict.' using errcode = 'check_violation';
  end if;
  for r in select user_id from dispute_participants where dispute_id = p_dispute loop v_consents := v_consents || jsonb_build_object(r.user_id::text, null); end loop;
  insert into dispute_external_reviewers (dispute_id, user_id, reviewer_kind, cost_bearer, requested_by, consents) values (p_dispute, p_user, p_kind, p_cost_bearer, auth.uid(), v_consents) returning id into v_id;
  perform _dispute_log(p_dispute, 'external_requested', jsonb_build_object('request', v_id, 'kind', p_kind, 'cost_bearer', p_cost_bearer));
  perform _dispute_notify_parties(p_dispute, 'external_consent', 'Your consent is needed', 'An outside specialist has been proposed for your dispute. Review and answer in your Disputes page. Cost: ' || p_cost_bearer || '.');
  return v_id;
end $$;
grant execute on function dispute_request_external(uuid, uuid, text, text) to authenticated;

create or replace function dispute_external_consent(p_request uuid, p_accept boolean) returns void language plpgsql security definer set search_path = public as $$
declare x dispute_external_reviewers; v_all boolean;
begin
  select * into x from dispute_external_reviewers where id = p_request for update;
  if not found or not _dispute_party(x.dispute_id) then raise exception 'Not found.' using errcode = 'insufficient_privilege'; end if;
  if x.revoked_at is not null then raise exception 'This request was withdrawn.'; end if;
  update dispute_external_reviewers set consents = consents || jsonb_build_object(auth.uid()::text, p_accept) where id = p_request returning * into x;
  select not exists (select 1 from jsonb_each(x.consents) c where c.value is distinct from 'true'::jsonb) into v_all;
  update dispute_external_reviewers set all_parties_consented = coalesce(v_all, false), revoked_at = case when p_accept then revoked_at else now() end where id = p_request;
  perform _dispute_log(x.dispute_id, 'external_consent', jsonb_build_object('request', p_request, 'accept', p_accept));
end $$;
grant execute on function dispute_external_consent(uuid, boolean) to authenticated;

create or replace function dispute_approve_external(p_request uuid, p_hours int default 168) returns void language plpgsql security definer set search_path = public as $$
declare x dispute_external_reviewers;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into x from dispute_external_reviewers where id = p_request for update;
  if not found then raise exception 'Not found.'; end if;
  if not x.all_parties_consented then raise exception 'Every party must consent first.' using errcode = 'check_violation'; end if;
  if x.requested_by = auth.uid() then raise exception 'Someone other than the requester must approve.' using errcode = 'insufficient_privilege'; end if;
  update dispute_external_reviewers set approved_by = auth.uid(), access_expires_at = now() + make_interval(hours => least(greatest(p_hours, 1), 720)) where id = p_request;
  perform _dispute_log(x.dispute_id, 'external_approved', jsonb_build_object('request', p_request));
  perform _notify(x.user_id, 'external_assignment', 'You were appointed on a dispute', 'Open the case in your account. Access ends automatically.');
end $$;
grant execute on function dispute_approve_external(uuid, int) to authenticated;

create or replace function dispute_external_case_file(p_dispute uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x dispute_external_reviewers; d disputes;
begin
  select * into x from dispute_external_reviewers where dispute_id = p_dispute and user_id = auth.uid() and revoked_at is null and all_parties_consented and access_expires_at > now();
  if not found then raise exception 'You don''t have access to this case.' using errcode = 'insufficient_privilege'; end if;
  select * into d from disputes where id = p_dispute;
  perform log_sensitive_access('view_case_bundle', d.subject_type, d.subject_id, p_dispute, 'External review');
  return jsonb_build_object('case', jsonb_build_object('ref', d.ref, 'category', d.category, 'summary', d.description, 'requested_outcome', d.requested_outcome, 'amount_minor', d.amount_minor, 'currency', d.currency),
    'expires_at', x.access_expires_at, 'kind', x.reviewer_kind,
    'bundle', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'from_role', (select pp.party_role from dispute_participants pp where pp.dispute_id = d.id and pp.user_id = e.author_id), 'body', e.body, 'attachments', e.attachments, 'created_at', e.created_at) order by e.created_at), '[]') from dispute_bundle_items b join dispute_evidence e on e.id = b.evidence_id where b.dispute_id = d.id));
end $$;
grant execute on function dispute_external_case_file(uuid) to authenticated;

create or replace function admin_set_risk_flag(p_user uuid, p_kind text, p_note text, p_active boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if p_user = auth.uid() then raise exception 'You can''t flag yourself.'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  insert into user_risk_flags (user_id, kind, note, active, created_by) values (p_user, p_kind, p_note, p_active, auth.uid());
  insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (auth.uid(), 'RISK_FLAG_SET', 'profile', p_user, jsonb_build_object('kind', p_kind, 'active', p_active));
end $$;
grant execute on function admin_set_risk_flag(uuid, text, text, boolean) to authenticated;

-- ==== 0048_fix_conversation_rls_recursion.sql
-- 0048: the original conversation policies referred to conversation_participants from inside a policy ON conversation_participants,
-- which PostgreSQL rejects ("infinite recursion detected in policy"). Any signed-in read of chats or messages failed.
-- Membership is now answered by a security-definer helper, which reads the table without re-entering the policy.
create or replace function is_conversation_member(p_conversation uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_participants where conversation_id = p_conversation and user_id = auth.uid())
$$;
revoke all on function is_conversation_member(uuid) from public, anon;
grant execute on function is_conversation_member(uuid) to authenticated;

drop policy if exists conversations_select_member on conversations;
create policy conversations_select_member on conversations for select using (is_conversation_member(id));
drop policy if exists conv_participants_select_own on conversation_participants;
create policy conv_participants_select_own on conversation_participants for select using (user_id = auth.uid() or is_conversation_member(conversation_id));
drop policy if exists messages_select_member on messages;
create policy messages_select_member on messages for select using (is_conversation_member(conversation_id));
drop policy if exists messages_insert_own_in_app on messages;
create policy messages_insert_own_in_app on messages for insert with check (
  sender_user_id = auth.uid() and channel = 'in_app' and direction = 'outbound' and is_conversation_member(conversation_id)
);

-- ==== 0049_countries_currencies_fx.sql
-- 0049: country-aware configuration, currencies, exchange-rate snapshots and per-country payment methods.
-- Nothing here assumes Nigeria. A country is data: turning one on is a configuration change plus provider setup, not a code change.

create table if not exists currencies (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  minor_units int not null default 2 check (minor_units between 0 and 4),
  symbol text,
  enabled boolean not null default false
);
create table if not exists countries (
  iso2 text primary key check (iso2 ~ '^[A-Z]{2}$'),
  name text not null,
  default_currency text not null references currencies(code),
  phone_code text not null,
  phone_pattern text not null,                      -- regex for the NATIONAL number, digits only, no trunk prefix
  postal_pattern text,
  address_fields jsonb not null,                    -- ordered [{key,label,required}]
  default_timezone text not null,
  timezones text[] not null,
  locale text not null,
  languages text[] not null,
  features jsonb not null default '{}',             -- e.g. {"sourcing":true,"transport":true,"deposits":true}
  data_retention jsonb not null default '{}',       -- e.g. {"verification_days":1825,"tracking_days":30}
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists country_payment_methods (
  country text not null references countries(iso2),
  method text not null check (method in ('bank_transfer','virtual_account','card','mobile_money','crypto')),
  provider text not null,
  currency text not null references currencies(code),
  enabled boolean not null default false,
  min_minor bigint check (min_minor is null or min_minor >= 0),
  max_minor bigint check (max_minor is null or max_minor > 0),
  note text,
  primary key (country, method, provider)
);
create table if not exists fx_rates (
  id uuid primary key default gen_random_uuid(),
  base text not null references currencies(code),
  quote text not null references currencies(code),
  rate numeric(24,10) not null check (rate > 0),
  source text not null check (char_length(trim(source)) >= 2),
  as_of timestamptz not null,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check (base <> quote),
  unique (base, quote, as_of)
);
create index if not exists fx_rates_pair_idx on fx_rates(base, quote, as_of desc);
-- A snapshot is what a person was shown and agreed to: the rate, where it came from, and the fee. It is never edited.
create table if not exists fx_snapshots (
  id uuid primary key default gen_random_uuid(),
  base text not null references currencies(code),
  quote text not null references currencies(code),
  rate numeric(24,10) not null check (rate > 0),
  source text not null,
  as_of timestamptz not null,
  fee_bps int not null default 0 check (fee_bps between 0 and 2000),
  base_amount_minor bigint not null check (base_amount_minor > 0),
  quote_amount_minor bigint not null check (quote_amount_minor >= 0),
  fee_minor bigint not null default 0 check (fee_minor >= 0),          -- in quote currency minor units
  purpose text not null default 'display',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create trigger fx_snapshots_append_only before update or delete on fx_snapshots for each row execute function block_ledger_mutation();
create trigger fx_rates_append_only before update or delete on fx_rates for each row execute function block_ledger_mutation();

alter table currencies enable row level security; alter table countries enable row level security; alter table country_payment_methods enable row level security;
alter table fx_rates enable row level security; alter table fx_snapshots enable row level security;
create policy currencies_read on currencies for select using (true);
create policy countries_read on countries for select using (true);
create policy country_methods_read on country_payment_methods for select using (enabled or caller_is_platform_admin());
create policy fx_rates_read on fx_rates for select using (auth.uid() is not null);
create policy fx_snapshots_own on fx_snapshots for select using (created_by = auth.uid() or caller_is_platform_admin());

insert into currencies (code, name, minor_units, symbol, enabled) values
  ('NGN','Nigerian naira',2,'₦',true),('GHS','Ghanaian cedi',2,'GH₵',false),('KES','Kenyan shilling',2,'KSh',false),('ZAR','South African rand',2,'R',false),
  ('GBP','Pound sterling',2,'£',false),('EUR','Euro',2,'€',false),('USD','US dollar',2,'$',false)
on conflict do nothing;

insert into countries (iso2, name, default_currency, phone_code, phone_pattern, postal_pattern, address_fields, default_timezone, timezones, locale, languages, features, data_retention, enabled) values
 ('NG','Nigeria','NGN','234','^[789][01][0-9]{8}$',null,'[{"key":"line1","label":"Street address","required":true},{"key":"city","label":"City / town","required":true},{"key":"lga","label":"Local government area","required":false},{"key":"state","label":"State","required":true}]','Africa/Lagos','{Africa/Lagos}','en-NG','{en}','{"sourcing":true,"transport":true,"deposits":true}','{"verification_days":1825,"tracking_days":30}',true),
 ('GH','Ghana','GHS','233','^[235][0-9]{8}$',null,'[{"key":"line1","label":"Street address","required":true},{"key":"city","label":"City / town","required":true},{"key":"region","label":"Region","required":true}]','Africa/Accra','{Africa/Accra}','en-GH','{en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('KE','Kenya','KES','254','^[17][0-9]{8}$','^[0-9]{5}$','[{"key":"line1","label":"Street address","required":true},{"key":"city","label":"Town","required":true},{"key":"county","label":"County","required":true},{"key":"postal","label":"Postal code","required":false}]','Africa/Nairobi','{Africa/Nairobi}','en-KE','{en,sw}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('ZA','South Africa','ZAR','27','^[1-8][0-9]{8}$','^[0-9]{4}$','[{"key":"line1","label":"Street address","required":true},{"key":"suburb","label":"Suburb","required":false},{"key":"city","label":"City","required":true},{"key":"province","label":"Province","required":true},{"key":"postal","label":"Postal code","required":true}]','Africa/Johannesburg','{Africa/Johannesburg}','en-ZA','{en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('GB','United Kingdom','GBP','44','^[1-9][0-9]{9}$','^[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}$','[{"key":"line1","label":"Address line 1","required":true},{"key":"line2","label":"Address line 2","required":false},{"key":"city","label":"Town / city","required":true},{"key":"postal","label":"Postcode","required":true}]','Europe/London','{Europe/London}','en-GB','{en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":2190,"tracking_days":30}',false),
 ('DE','Germany','EUR','49','^[1-9][0-9]{6,12}$','^[0-9]{5}$','[{"key":"line1","label":"Street and number","required":true},{"key":"postal","label":"Postleitzahl","required":true},{"key":"city","label":"City","required":true}]','Europe/Berlin','{Europe/Berlin}','de-DE','{de,en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('FR','France','EUR','33','^[1-9][0-9]{8}$','^[0-9]{5}$','[{"key":"line1","label":"Number and street","required":true},{"key":"postal","label":"Code postal","required":true},{"key":"city","label":"City","required":true}]','Europe/Paris','{Europe/Paris}','fr-FR','{fr,en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('US','United States','USD','1','^[2-9][0-9]{9}$','^[0-9]{5}(-[0-9]{4})?$','[{"key":"line1","label":"Street address","required":true},{"key":"line2","label":"Apt / suite","required":false},{"key":"city","label":"City","required":true},{"key":"state","label":"State","required":true},{"key":"postal","label":"ZIP code","required":true}]','America/New_York','{America/New_York,America/Chicago,America/Denver,America/Los_Angeles}','en-US','{en,es}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false)
on conflict do nothing;

-- Methods are listed but all OFF: a method is switched on only after its provider is configured and tested.
insert into country_payment_methods (country, method, provider, currency, enabled, note) values
  ('NG','virtual_account','paystack','NGN',false,'Paystack dedicated virtual accounts (registered businesses in Nigeria and Ghana). Needs go-live and provider credentials.'),
  ('NG','bank_transfer','paystack','NGN',false,'Provider-hosted checkout with bank transfer.'),
  ('NG','card','paystack','NGN',false,'Provider-hosted card checkout only. TES never sees card numbers.'),
  ('NG','crypto','none','NGN',false,'No crypto provider is integrated.'),
  ('GH','virtual_account','paystack','GHS',false,'Paystack DVA is offered in Ghana; not configured.')
on conflict do nothing;

create or replace function country_payment_methods_available(p_country text) returns table (method text, provider text, currency text, min_minor bigint, max_minor bigint)
language sql stable security definer set search_path = public as $$
  select m.method, m.provider, m.currency, m.min_minor, m.max_minor from country_payment_methods m join countries c on c.iso2 = m.country where m.country = p_country and m.enabled and c.enabled
$$;
grant execute on function country_payment_methods_available(text) to authenticated, anon;

create or replace function admin_set_country(p_iso2 text, p_enabled boolean, p_features jsonb, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform assert_platform_admin();
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  select to_jsonb(c) into v_before from countries c where iso2 = p_iso2;
  if v_before is null then raise exception 'Unknown country.'; end if;
  update countries set enabled = p_enabled, features = coalesce(p_features, features), updated_at = now() where iso2 = p_iso2;
  insert into audit_log (actor_user_id, action, entity_type, before_state, after_state, metadata) values (auth.uid(), 'COUNTRY_SET', 'country', v_before, jsonb_build_object('enabled', p_enabled, 'features', p_features), jsonb_build_object('iso2', p_iso2, 'note', p_note));
end $$;
grant execute on function admin_set_country(text, boolean, jsonb, text) to authenticated;

create or replace function admin_set_payment_method(p_country text, p_method text, p_provider text, p_enabled boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  update country_payment_methods set enabled = p_enabled, note = coalesce(p_note, note) where country = p_country and method = p_method and provider = p_provider;
  if not found then raise exception 'That method is not configured for this country.'; end if;
  insert into audit_log (actor_user_id, action, entity_type, after_state, metadata) values (auth.uid(), 'PAYMENT_METHOD_SET', 'country_payment_method', jsonb_build_object('enabled', p_enabled), jsonb_build_object('country', p_country, 'method', p_method, 'provider', p_provider, 'note', p_note));
end $$;
grant execute on function admin_set_payment_method(text, text, text, boolean, text) to authenticated;

create or replace function admin_record_fx_rate(p_base text, p_quote text, p_rate numeric, p_source text, p_as_of timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  insert into fx_rates (base, quote, rate, source, as_of, recorded_by) values (p_base, p_quote, p_rate, p_source, coalesce(p_as_of, now()), auth.uid()) returning id into v_id;
  return v_id;
end $$;
grant execute on function admin_record_fx_rate(text, text, numeric, text, timestamptz) to authenticated;

-- Convert using the latest recorded rate and keep the evidence. All arithmetic is exact decimal; amounts are minor units.
-- Rates are never invented: with no recorded rate the call fails instead of guessing.
create or replace function fx_quote(p_base text, p_quote text, p_base_minor bigint, p_fee_bps int default 0, p_purpose text default 'display') returns fx_snapshots
language plpgsql security definer set search_path = public as $$
declare v_rate fx_rates; v_mu_b int; v_mu_q int; v_gross numeric; v_fee numeric; v_s fx_snapshots;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if p_base = p_quote then raise exception 'Both currencies are the same; no conversion is needed.'; end if;
  if p_base_minor <= 0 then raise exception 'Amount must be positive.'; end if;
  select * into v_rate from fx_rates where base = p_base and quote = p_quote order by as_of desc limit 1;
  if not found then raise exception 'There is no exchange rate on record for % to %.', p_base, p_quote using errcode = 'no_data_found'; end if;
  select minor_units into v_mu_b from currencies where code = p_base; select minor_units into v_mu_q from currencies where code = p_quote;
  v_gross := (p_base_minor::numeric / power(10::numeric, v_mu_b)) * v_rate.rate * power(10::numeric, v_mu_q);
  v_fee := round(v_gross * p_fee_bps / 10000);
  insert into fx_snapshots (base, quote, rate, source, as_of, fee_bps, base_amount_minor, quote_amount_minor, fee_minor, purpose, created_by)
  values (p_base, p_quote, v_rate.rate, v_rate.source, v_rate.as_of, p_fee_bps, p_base_minor, greatest(round(v_gross) - v_fee, 0), v_fee, p_purpose, auth.uid()) returning * into v_s;
  return v_s;
end $$;
grant execute on function fx_quote(text, text, bigint, int, text) to authenticated;

-- Phone validation that follows the country configuration.
create or replace function phone_is_valid(p_country text, p_national text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select regexp_replace(p_national, '[^0-9]', '', 'g') ~ phone_pattern from countries where iso2 = p_country), false)
$$;
grant execute on function phone_is_valid(text, text) to authenticated, anon;

-- ==== 0050_verification_subsystem.sql
-- 0050: identity, business and credential verification.
-- Different things are tracked separately (contact, identity, business, AML screening, role credentials, payout account) and a person
-- may have some and not others. Raw national identifiers (NIN, BVN, ID numbers) and biometrics are never stored here: a provider
-- confirms them and we keep only the outcome, a provider reference and at most the last four characters.
-- Provider results come in through verification_apply_provider_result(), which only the server (service role) can call.

-- Definer functions (verification decisions) must be able to set profile verification even though the person making the decision is
-- not a platform administrator. The guards now apply to direct end-user writes only (current_user = the API role).
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated','anon') and not caller_is_platform_admin() then
    if new.role is distinct from old.role or new.is_platform_admin is distinct from old.is_platform_admin or new.verification_status is distinct from old.verification_status then
      raise exception 'Only TES operations can change role, admin access or verification.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
create or replace function seller_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated','anon') and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.on_time_rate := 0; new.trust_score := 0;
    elsif new.verification_status is distinct from old.verification_status or new.on_time_rate is distinct from old.on_time_rate or new.trust_score is distinct from old.trust_score then
      raise exception 'Only TES operations can change verification or trust scores.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
create or replace function agent_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated','anon') and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.total_offered := 0; new.total_accepted := 0; new.total_declined := 0; new.total_expired := 0;
      new.total_completed := 0; new.total_failed := 0; new.rating := 5.0; new.last_failure_at := null;
    elsif new.verification_status is distinct from old.verification_status or new.rating is distinct from old.rating or new.last_failure_at is distinct from old.last_failure_at
       or new.total_offered is distinct from old.total_offered or new.total_accepted is distinct from old.total_accepted or new.total_declined is distinct from old.total_declined
       or new.total_expired is distinct from old.total_expired or new.total_completed is distinct from old.total_completed or new.total_failed is distinct from old.total_failed then
      raise exception 'Only TES operations can change verification, rating or delivery history.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

create sequence if not exists verification_case_seq;

-- ---- Policies: what each country needs for each role -----------------------------------------------------------------------
create table if not exists verification_policies (
  id uuid primary key default gen_random_uuid(),
  country text not null references countries(iso2),
  role text not null check (role in ('buyer','seller','sourcer','agent')),
  subject_type text not null check (subject_type in ('individual','business')),
  required_checks jsonb not null,        -- [{"check":"identity","providers":["smile_id"],"document_types":["passport","national_id","drivers_license"]}]
  capabilities jsonb not null,           -- {"withdraw":["identity","payout"],"receive_assignments":["identity","role_credential"]}
  document_types jsonb not null default '[]',   -- [{"type":"drivers_license","expires":true,"required_for":["agent"]}]
  consent_version text not null default 'v1',
  retention_days int not null default 1825,
  review_notes text,
  enabled boolean not null default true,
  unique (country, role, subject_type)
);
alter table verification_policies enable row level security;
create policy verification_policies_read on verification_policies for select using (auth.uid() is not null);

-- ---- Cases -----------------------------------------------------------------------------------------------------------------------
create table if not exists verification_cases (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('TES-V-' || lpad(nextval('verification_case_seq')::text, 6, '0')),
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('buyer','seller','sourcer','agent')),
  subject_type text not null default 'individual' check (subject_type in ('individual','business')),
  country text not null references countries(iso2),
  stage text not null default 'draft' check (stage in ('draft','submitted','automated_pending','manual_review','info_requested','verified','rejected','suspended')),
  risk_level text not null default 'low' check (risk_level in ('low','medium','high')),
  escalated boolean not null default false,
  provider text,
  provider_job_ref text,
  consent_version text,
  consent_at timestamptz,
  reviewer_id uuid references profiles(id),
  decision_note text,
  rejection_reason text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists verification_cases_one_open on verification_cases(user_id, role, subject_type) where stage not in ('rejected');
create index if not exists verification_cases_stage_idx on verification_cases(stage, submitted_at);

create table if not exists verification_checks (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references verification_cases(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  check_type text not null check (check_type in ('contact','identity','business','aml','role_credential','payout')),
  status text not null default 'not_started' check (status in ('not_started','pending','passed','failed','needs_review','expired')),
  provider text,                  -- 'smile_id', 'manual', 'paystack', ...
  provider_ref text,
  result_summary jsonb not null default '{}',     -- outcome only (no raw identifiers)
  decided_by uuid references profiles(id),
  completed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, check_type)
);
create index if not exists verification_checks_user_idx on verification_checks(user_id, check_type, status);
-- Raw identifiers must never reach this table, even by a mistaken integration.
create or replace function verification_checks_no_raw_ids() returns trigger language plpgsql as $$
begin
  if new.result_summary ?| array['nin','bvn','id_number','national_id','passport_number','document_number','selfie','face','biometric','biometrics','template'] then
    raise exception 'Raw identifiers and biometric data must not be stored in verification results.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger verification_checks_no_raw_ids_trg before insert or update on verification_checks for each row execute function verification_checks_no_raw_ids();

create table if not exists verification_documents (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references verification_cases(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  doc_type text not null check (doc_type in ('national_id','passport','drivers_license','proof_of_address','business_registration','tax_certificate','ownership_evidence','vehicle_registration','vehicle_insurance','commercial_transport_license','safety_check','permit','other')),
  storage_path text not null,
  status text not null default 'uploaded' check (status in ('uploaded','accepted','rejected','expired')),
  rejected_reason text,
  issued_at date,
  expires_at date,
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  uploaded_at timestamptz not null default now(),
  check (storage_path like user_id::text || '/%')
);
create index if not exists verification_documents_case_idx on verification_documents(case_id);
create index if not exists verification_documents_expiry_idx on verification_documents(expires_at) where status = 'accepted';

create table if not exists verification_case_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references verification_cases(id) on delete cascade,
  actor_id uuid references profiles(id),
  kind text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists verification_case_events_idx on verification_case_events(case_id, created_at);
create trigger verification_case_events_append_only before update or delete on verification_case_events for each row execute function block_ledger_mutation();

-- Inbound provider callbacks: one row per delivered event so replays are ignored and spoofed ones are visible.
create table if not exists verification_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  signature_valid boolean not null,
  payload_hash text not null,
  outcome text not null,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- Businesses and the people authorised to act for them.
create table if not exists businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  legal_name text not null check (char_length(trim(legal_name)) >= 2),
  registration_country text not null references countries(iso2),
  registration_number text,
  tax_id_last4 text check (tax_id_last4 is null or char_length(tax_id_last4) <= 4),
  address jsonb not null default '{}',
  status text not null default 'draft' check (status in ('draft','submitted','verified','rejected','suspended')),
  created_at timestamptz not null default now()
);
create table if not exists business_representatives (
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  is_owner boolean not null default false,
  authorization_document uuid references verification_documents(id),
  primary key (business_id, user_id)
);
create table if not exists transporter_vehicles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  vehicle_type text not null check (vehicle_type in ('bicycle','bike','car','van','truck')),
  plate text not null,
  capacity_kg int check (capacity_kg is null or capacity_kg > 0),
  ownership text not null check (ownership in ('owned','authorized')),
  status text not null default 'pending' check (status in ('pending','verified','rejected','expired')),
  created_at timestamptz not null default now(),
  unique (owner_id, plate)
);

alter table verification_cases enable row level security; alter table verification_checks enable row level security; alter table verification_documents enable row level security;
alter table verification_case_events enable row level security; alter table verification_provider_events enable row level security;
alter table businesses enable row level security; alter table business_representatives enable row level security; alter table transporter_vehicles enable row level security;
create policy verification_cases_own on verification_cases for select using (user_id = auth.uid());
create policy verification_checks_own on verification_checks for select using (user_id = auth.uid());
create policy verification_documents_own on verification_documents for select using (user_id = auth.uid());
create policy verification_events_own on verification_case_events for select using (exists (select 1 from verification_cases c where c.id = case_id and c.user_id = auth.uid()) and kind in ('submitted','info_requested','verified','rejected','suspended'));
create policy businesses_owner on businesses for select using (owner_id = auth.uid() or exists (select 1 from business_representatives r where r.business_id = id and r.user_id = auth.uid()));
create policy business_reps_own on business_representatives for select using (user_id = auth.uid() or exists (select 1 from businesses b where b.id = business_id and b.owner_id = auth.uid()));
create policy vehicles_owner on transporter_vehicles for select using (owner_id = auth.uid());
-- Reviewers get data only through the review functions below (minimal fields, access logged); no table-level reviewer reads.

-- Private bucket for uploaded documents. A person can add to and read their own folder; nothing can be overwritten or deleted by them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('verification-docs', 'verification-docs', false, 10485760, array['image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;
create policy verification_docs_owner_insert on storage.objects for insert with check (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy verification_docs_owner_read on storage.objects for select using (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---- Seed policies (editable by operations through migrations / SQL; no code change needed to adjust) ---------------------------------
insert into verification_policies (country, role, subject_type, required_checks, capabilities, document_types, consent_version) values
 ('NG','buyer','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"],"note":"Needed for withdrawals and higher limits, not to sign up"}]','{"withdraw":["identity","payout"],"high_value_transactions":["identity"]}','[{"type":"national_id"},{"type":"passport"},{"type":"drivers_license","expires":true}]','ng-v1'),
 ('NG','seller','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"payout"}]','{"withdraw":["identity","payout"],"list_regulated_goods":["identity","role_credential"]}','[{"type":"national_id"},{"type":"passport"},{"type":"proof_of_address"},{"type":"permit","expires":true}]','ng-v1'),
 ('NG','seller','business','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"business","providers":["smile_id"],"note":"CAC registration lookup through an authorised provider"},{"check":"payout"}]','{"withdraw":["identity","business","payout"],"high_value_transactions":["identity","business"]}','[{"type":"business_registration"},{"type":"tax_certificate"},{"type":"ownership_evidence"},{"type":"proof_of_address"},{"type":"permit","expires":true}]','ng-v1'),
 ('NG','sourcer','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"payout"}]','{"withdraw":["identity","payout"],"accept_sourcing_requests":["identity"]}','[{"type":"national_id"},{"type":"passport"},{"type":"proof_of_address"}]','ng-v1'),
 ('NG','agent','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"aml","providers":["screening_provider"],"note":"Sanctions and PEP screening where required"},{"check":"role_credential"},{"check":"payout"}]','{"withdraw":["identity","payout"],"receive_assignments":["identity","role_credential"],"high_value_transport":["identity","role_credential","aml"]}','[{"type":"drivers_license","expires":true,"required":true},{"type":"vehicle_registration","expires":true,"required":true},{"type":"vehicle_insurance","expires":true},{"type":"commercial_transport_license","expires":true},{"type":"safety_check","expires":true},{"type":"proof_of_address"}]','ng-v1'),
 ('NG','agent','business','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"business","providers":["smile_id"]},{"check":"role_credential"},{"check":"payout"}]','{"withdraw":["identity","business","payout"],"receive_assignments":["identity","business","role_credential"]}','[{"type":"business_registration"},{"type":"vehicle_registration","expires":true},{"type":"vehicle_insurance","expires":true},{"type":"commercial_transport_license","expires":true}]','ng-v1')
on conflict do nothing;

-- ---- Helpers ---------------------------------------------------------------------------------------------------------------------
create or replace function _vcase_event(p_case uuid, p_kind text, p_detail jsonb default '{}') returns void language sql security definer set search_path = public as $$
  insert into verification_case_events (case_id, actor_id, kind, detail) values (p_case, auth.uid(), p_kind, coalesce(p_detail, '{}'))
$$;
revoke all on function _vcase_event(uuid, text, jsonb) from public, anon, authenticated;

-- Each kind of verification, separately. The newest passed, unexpired result per kind counts.
create or replace function verification_summary(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'account_created', true,
    'contact_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'contact' and status = 'passed' and (expires_at is null or expires_at > now())),
    'identity_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'identity' and status = 'passed' and (expires_at is null or expires_at > now())),
    'business_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'business' and status = 'passed' and (expires_at is null or expires_at > now())),
    'aml_screened', exists (select 1 from verification_checks where user_id = p_user and check_type = 'aml' and status = 'passed' and (expires_at is null or expires_at > now())),
    'role_credentials_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'role_credential' and status = 'passed' and (expires_at is null or expires_at > now())),
    'payout_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'payout' and status = 'passed' and (expires_at is null or expires_at > now())))
$$;
revoke all on function verification_summary(uuid) from public, anon;
grant execute on function verification_summary(uuid) to service_role;

create or replace function my_verification() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  return jsonb_build_object('summary', verification_summary(auth.uid()),
    'cases', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'ref', c.ref, 'role', c.role, 'subject_type', c.subject_type, 'country', c.country, 'stage', c.stage, 'submitted_at', c.submitted_at, 'decided_at', c.decided_at, 'rejection_reason', c.rejection_reason,
      'checks', (select coalesce(jsonb_agg(jsonb_build_object('check_type', k.check_type, 'status', k.status, 'expires_at', k.expires_at)), '[]') from verification_checks k where k.case_id = c.id),
      'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'doc_type', d.doc_type, 'status', d.status, 'expires_at', d.expires_at, 'rejected_reason', d.rejected_reason)), '[]') from verification_documents d where d.case_id = c.id)) order by c.created_at desc), '[]') from verification_cases c where c.user_id = auth.uid()));
end $$;
grant execute on function my_verification() to authenticated;

-- Who may do what. Table-driven so countries differ without code changes. Returns the reasons when not allowed.
create or replace function capability_check(p_user uuid, p_capability text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_role text; v_country text; v_req jsonb; v_sum jsonb; v_missing text[] := '{}'; k text; v_subject text;
begin
  select case p.role when 'agent' then 'agent' else p.role::text end, coalesce(p.country, 'NG') into v_role, v_country from profiles p where p.id = p_user;
  if v_role is null then return jsonb_build_object('allowed', false, 'missing', array['account']); end if;
  v_sum := verification_summary(p_user);
  -- Use the person's own business case if they have one, otherwise the individual policy.
  select vp.capabilities into v_req from verification_policies vp where vp.country = v_country and vp.role = v_role and vp.enabled
    and vp.subject_type = coalesce((select c.subject_type from verification_cases c where c.user_id = p_user and c.role = v_role and c.stage <> 'rejected' order by c.created_at desc limit 1), 'individual');
  if v_req is null then select vp.capabilities into v_req from verification_policies vp where vp.country = v_country and vp.role = v_role and vp.subject_type = 'individual'; end if;
  if v_req is null or not (v_req ? p_capability) then
    -- No policy for this country/capability: money-out and assignments stay locked by default.
    if p_capability in ('withdraw','receive_assignments') then return jsonb_build_object('allowed', false, 'missing', array['policy_not_configured']); end if;
    return jsonb_build_object('allowed', true, 'missing', '{}'::text[]);
  end if;
  for k in select jsonb_array_elements_text(v_req->p_capability) loop
    if not coalesce((v_sum->>(case k when 'identity' then 'identity_verified' when 'business' then 'business_verified' when 'aml' then 'aml_screened' when 'role_credential' then 'role_credentials_verified' when 'payout' then 'payout_verified' when 'contact' then 'contact_verified' else k end))::boolean, false) then v_missing := v_missing || k::text; end if;
  end loop;
  return jsonb_build_object('allowed', cardinality(v_missing) = 0, 'missing', v_missing);
end $$;
revoke all on function capability_check(uuid, text) from public, anon;
grant execute on function capability_check(uuid, text) to service_role, authenticated;
create or replace function my_capability(p_capability text) returns jsonb language sql stable security definer set search_path = public as $$ select capability_check(auth.uid(), p_capability) $$;
grant execute on function my_capability(text) to authenticated;

-- ---- The person's side ---------------------------------------------------------------------------------------------------------------
create or replace function verification_start_case(p_role text, p_subject_type text, p_country text, p_consent_version text) returns verification_cases language plpgsql security definer set search_path = public as $$
declare v_c verification_cases; v_pol verification_policies; v_actual text;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  select case role when 'agent' then 'agent' else role::text end into v_actual from profiles where id = auth.uid();
  if p_role <> v_actual then raise exception 'You can only verify for the role your account has.'; end if;
  select * into v_pol from verification_policies where country = p_country and role = p_role and subject_type = p_subject_type and enabled;
  if not found then raise exception 'Verification for this country and role is not available yet.' using errcode = 'no_data_found'; end if;
  if p_consent_version is distinct from v_pol.consent_version then raise exception 'Please read and accept the current consent notice.'; end if;
  select * into v_c from verification_cases where user_id = auth.uid() and role = p_role and subject_type = p_subject_type and stage <> 'rejected';
  if found then return v_c; end if;
  insert into verification_cases (user_id, role, subject_type, country, consent_version, consent_at) values (auth.uid(), p_role, p_subject_type, p_country, p_consent_version, now()) returning * into v_c;
  insert into verification_checks (case_id, user_id, check_type, status) select v_c.id, auth.uid(), (j->>'check'), 'not_started' from jsonb_array_elements(v_pol.required_checks) j;
  perform _vcase_event(v_c.id, 'started', jsonb_build_object('consent_version', p_consent_version));
  return v_c;
end $$;
grant execute on function verification_start_case(text, text, text, text) to authenticated;

create or replace function verification_add_document(p_case uuid, p_doc_type text, p_path text, p_issued date, p_expires date) returns uuid language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_id uuid;
begin
  select * into c from verification_cases where id = p_case and user_id = auth.uid();
  if not found then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if c.stage not in ('draft','info_requested') then raise exception 'Documents can only be added while the case is a draft or more information was requested.' using errcode = 'check_violation'; end if;
  if p_path not like auth.uid()::text || '/%' then raise exception 'Upload documents to your own folder.' using errcode = 'insufficient_privilege'; end if;
  if p_expires is not null and p_expires <= current_date then raise exception 'That document has already expired.' using errcode = 'check_violation'; end if;
  insert into verification_documents (case_id, user_id, doc_type, storage_path, issued_at, expires_at) values (p_case, auth.uid(), p_doc_type, p_path, p_issued, p_expires) returning id into v_id;
  perform _vcase_event(p_case, 'document_added', jsonb_build_object('doc_type', p_doc_type));
  return v_id;
end $$;
grant execute on function verification_add_document(uuid, text, text, date, date) to authenticated;

create or replace function verification_submit_case(p_case uuid) returns void language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_pol verification_policies; r jsonb; v_missing text[] := '{}';
begin
  select * into c from verification_cases where id = p_case and user_id = auth.uid() for update;
  if not found then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if c.stage not in ('draft','info_requested') then raise exception 'This case was already submitted.' using errcode = 'check_violation'; end if;
  select * into v_pol from verification_policies where country = c.country and role = c.role and subject_type = c.subject_type;
  for r in select * from jsonb_array_elements(v_pol.document_types) loop
    if coalesce((r->>'required')::boolean, false) and not exists (select 1 from verification_documents d where d.case_id = p_case and d.doc_type = r->>'type' and d.status in ('uploaded','accepted')) then v_missing := v_missing || (r->>'type'); end if;
  end loop;
  if cardinality(v_missing) > 0 then raise exception 'Missing required documents: %.', array_to_string(v_missing, ', ') using errcode = 'check_violation'; end if;
  update verification_cases set stage = 'submitted', submitted_at = now(), updated_at = now() where id = p_case;
  update verification_checks set status = 'pending', updated_at = now() where case_id = p_case and status in ('not_started') and check_type <> 'contact';
  perform _vcase_event(p_case, 'submitted');
end $$;
grant execute on function verification_submit_case(uuid) to authenticated;

-- ---- Provider callbacks (server only) ---------------------------------------------------------------------------------------------------
-- The Edge Function verifies the provider's signature, then calls this. A call with signature_valid = false is recorded and ignored.
create or replace function verification_apply_provider_result(p_provider text, p_event_id text, p_signature_valid boolean, p_payload_hash text, p_case uuid, p_check text, p_status text, p_provider_ref text, p_summary jsonb, p_expires timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_row verification_checks;
begin
  begin
    insert into verification_provider_events (provider, event_id, signature_valid, payload_hash, outcome) values (p_provider, p_event_id, p_signature_valid, p_payload_hash, case when p_signature_valid then 'received' else 'rejected_bad_signature' end);
  exception when unique_violation then return 'duplicate_ignored';
  end;
  if not p_signature_valid then return 'rejected_bad_signature'; end if;
  if p_status not in ('passed','failed','needs_review','pending') then raise exception 'Unknown status.'; end if;
  select * into c from verification_cases where id = p_case for update;
  if not found then return 'unknown_case'; end if;
  select * into v_row from verification_checks where case_id = p_case and check_type = p_check for update;
  if not found then return 'unknown_check'; end if;
  update verification_checks set status = p_status, provider = p_provider, provider_ref = p_provider_ref, result_summary = coalesce(p_summary, '{}'), completed_at = case when p_status in ('passed','failed') then now() end,
    expires_at = case when p_status = 'passed' then p_expires end, updated_at = now() where id = v_row.id;
  insert into verification_case_events (case_id, kind, detail) values (p_case, 'provider_result', jsonb_build_object('provider', p_provider, 'check', p_check, 'status', p_status));
  -- A failed or doubtful result is never an approval: it routes the case to a person.
  if p_status in ('failed','needs_review') and c.stage in ('submitted','automated_pending') then update verification_cases set stage = 'manual_review', updated_at = now() where id = p_case;
  elsif c.stage = 'submitted' then update verification_cases set stage = 'automated_pending', provider = p_provider, updated_at = now() where id = p_case; end if;
  return 'applied';
end $$;
revoke all on function verification_apply_provider_result(text, text, boolean, text, uuid, text, text, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function verification_apply_provider_result(text, text, boolean, text, uuid, text, text, text, jsonb, timestamptz) to service_role;

-- ---- Reviewers -----------------------------------------------------------------------------------------------------------------------------
-- Minimal fields: reference, first name and country, stage, what is pending. No identifiers, no document paths.
create or replace function verification_review_queue(p_stage text default 'manual_review', p_limit int default 50, p_offset int default 0)
returns table (id uuid, ref text, role text, subject_type text, country text, stage text, risk_level text, escalated boolean, submitted_at timestamptz, first_name text, pending_checks int, failed_checks int, docs_expiring_30d int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['verification_reviewer']);
  return query select c.id, c.ref, c.role, c.subject_type, c.country, c.stage, c.risk_level, c.escalated, c.submitted_at, split_part(p.display_name, ' ', 1),
    (select count(*)::int from verification_checks k where k.case_id = c.id and k.status in ('pending','needs_review')),
    (select count(*)::int from verification_checks k where k.case_id = c.id and k.status = 'failed'),
    (select count(*)::int from verification_documents d where d.case_id = c.id and d.status = 'accepted' and d.expires_at < current_date + 30)
   from verification_cases c join profiles p on p.id = c.user_id
   where case p_stage when 'all' then true when 'expiring' then exists (select 1 from verification_documents d where d.case_id = c.id and d.status = 'accepted' and d.expires_at < current_date + 30) when 'escalated' then c.escalated else c.stage = p_stage end
   order by c.risk_level desc, c.submitted_at nulls last limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
grant execute on function verification_review_queue(text, int, int) to authenticated;

create or replace function verification_review_case(p_case uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_name text;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into c from verification_cases where id = p_case;
  if not found then raise exception 'Case not found.'; end if;
  if c.user_id = auth.uid() then raise exception 'You can''t review your own verification.' using errcode = 'insufficient_privilege'; end if;
  perform log_sensitive_access('view_identity', 'verification_case', p_case, null, 'Verification review');
  select display_name into v_name from profiles where id = c.user_id;
  return jsonb_build_object('case', jsonb_build_object('id', c.id, 'ref', c.ref, 'role', c.role, 'subject_type', c.subject_type, 'country', c.country, 'stage', c.stage, 'risk_level', c.risk_level, 'escalated', c.escalated, 'submitted_at', c.submitted_at, 'decision_note', c.decision_note, 'consent_version', c.consent_version, 'consent_at', c.consent_at),
    'name', v_name,
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('check_type', k.check_type, 'status', k.status, 'provider', k.provider, 'provider_ref', k.provider_ref, 'summary', k.result_summary, 'completed_at', k.completed_at, 'expires_at', k.expires_at)), '[]') from verification_checks k where k.case_id = p_case),
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'doc_type', d.doc_type, 'status', d.status, 'issued_at', d.issued_at, 'expires_at', d.expires_at, 'rejected_reason', d.rejected_reason)), '[]') from verification_documents d where d.case_id = p_case),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'detail', e.detail, 'actor_id', e.actor_id, 'created_at', e.created_at) order by e.created_at), '[]') from verification_case_events e where e.case_id = p_case));
end $$;
grant execute on function verification_review_case(uuid) to authenticated;

-- Reviewer rules: no self-review; AML can only come from a provider; identity can be set by hand only when the provider asked for a person to look.
create or replace function verification_set_check(p_case uuid, p_check text, p_status text, p_note text, p_expires timestamptz default null) returns void language plpgsql security definer set search_path = public as $$
declare c verification_cases; k verification_checks;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into c from verification_cases where id = p_case for update;
  if not found then raise exception 'Case not found.'; end if;
  if c.user_id = auth.uid() then raise exception 'You can''t review your own verification.' using errcode = 'insufficient_privilege'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  select * into k from verification_checks where case_id = p_case and check_type = p_check for update;
  if not found then raise exception 'This case has no % check.', p_check; end if;
  if p_status not in ('passed','failed','needs_review') then raise exception 'Choose passed, failed or needs_review.'; end if;
  if p_check = 'aml' and p_status = 'passed' then raise exception 'Sanctions and PEP screening can only be passed by the screening provider.' using errcode = 'insufficient_privilege'; end if;
  if p_check = 'identity' and p_status = 'passed' and k.status <> 'needs_review' then raise exception 'Identity can be confirmed by hand only after the provider asked for a manual review.' using errcode = 'insufficient_privilege'; end if;
  if p_check = 'contact' and p_status = 'passed' then raise exception 'Contact details are verified by the code sent to the person, not by a reviewer.' using errcode = 'insufficient_privilege'; end if;
  update verification_checks set status = p_status, provider = coalesce(provider, 'manual'), decided_by = auth.uid(), completed_at = now(), expires_at = case when p_status = 'passed' then p_expires end, result_summary = result_summary || jsonb_build_object('manual_note', p_note), updated_at = now() where id = k.id;
  perform _vcase_event(p_case, 'check_set', jsonb_build_object('check', p_check, 'status', p_status, 'note', p_note));
end $$;
grant execute on function verification_set_check(uuid, text, text, text, timestamptz) to authenticated;

create or replace function verification_review_document(p_doc uuid, p_accept boolean, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare d verification_documents;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into d from verification_documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.user_id = auth.uid() then raise exception 'You can''t review your own documents.' using errcode = 'insufficient_privilege'; end if;
  if not p_accept and char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why the document is rejected.'; end if;
  update verification_documents set status = case when p_accept then 'accepted' else 'rejected' end, rejected_reason = case when p_accept then null else p_reason end, reviewed_by = auth.uid(), reviewed_at = now() where id = p_doc;
  perform _vcase_event(d.case_id, 'document_reviewed', jsonb_build_object('doc', p_doc, 'accepted', p_accept));
end $$;
grant execute on function verification_review_document(uuid, boolean, text) to authenticated;

create or replace function verification_decide(p_case uuid, p_decision text, p_note text, p_reason text default null) returns void language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_pol verification_policies; r jsonb; v_missing text[] := '{}'; v_status verification_status;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into c from verification_cases where id = p_case for update;
  if not found then raise exception 'Case not found.'; end if;
  if c.user_id = auth.uid() then raise exception 'You can''t review your own verification.' using errcode = 'insufficient_privilege'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A review note is required.'; end if;
  if p_decision = 'approve' then
    if c.stage not in ('submitted','automated_pending','manual_review') then raise exception 'A % case can''t be approved.', c.stage using errcode = 'check_violation'; end if;
    select * into v_pol from verification_policies where country = c.country and role = c.role and subject_type = c.subject_type;
    -- Every non-contact check the policy asks for (except payout, which is approved separately) must already have passed.
    for r in select * from jsonb_array_elements(v_pol.required_checks) loop
      if (r->>'check') not in ('contact','payout') and not exists (select 1 from verification_checks k where k.case_id = p_case and k.check_type = r->>'check' and k.status = 'passed') then v_missing := v_missing || (r->>'check'); end if;
    end loop;
    if cardinality(v_missing) > 0 then raise exception 'Can''t approve: these checks have not passed: %.', array_to_string(v_missing, ', ') using errcode = 'check_violation'; end if;
    if exists (select 1 from verification_documents d where d.case_id = p_case and d.status = 'uploaded' and d.doc_type in ('drivers_license','vehicle_registration','business_registration')) then raise exception 'Review the key documents first.' using errcode = 'check_violation'; end if;
    update verification_cases set stage = 'verified', reviewer_id = auth.uid(), decision_note = p_note, decided_at = now(), updated_at = now() where id = p_case;
    update profiles set verification_status = 'verified' where id = c.user_id;
    if c.role = 'seller' then update seller_profiles set verification_status = 'verified' where user_id = c.user_id;
    elsif c.role = 'agent' then update agent_profiles set verification_status = 'verified' where user_id = c.user_id; end if;
    perform _notify(c.user_id, 'verification_verified', 'You are verified', 'Your ' || c.role || ' verification was approved.');
  elsif p_decision = 'reject' then
    if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give the person a reason they can act on.'; end if;
    update verification_cases set stage = 'rejected', reviewer_id = auth.uid(), decision_note = p_note, rejection_reason = p_reason, decided_at = now(), updated_at = now() where id = p_case;
    update profiles set verification_status = 'unverified' where id = c.user_id;
    perform _notify(c.user_id, 'verification_rejected', 'Verification was not approved', p_reason);
  elsif p_decision = 'request_info' then
    if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say what you need.'; end if;
    update verification_cases set stage = 'info_requested', reviewer_id = auth.uid(), decision_note = p_note, updated_at = now() where id = p_case;
    perform _notify(c.user_id, 'verification_info', 'We need more information', p_reason);
  elsif p_decision = 'escalate' then
    update verification_cases set escalated = true, stage = case when stage in ('submitted','automated_pending') then 'manual_review' else stage end, risk_level = 'high', updated_at = now() where id = p_case;
  elsif p_decision = 'suspend' then
    update verification_cases set stage = 'suspended', reviewer_id = auth.uid(), decision_note = p_note, decided_at = now(), updated_at = now() where id = p_case;
    update profiles set verification_status = 'pending' where id = c.user_id;
    perform _notify(c.user_id, 'verification_suspended', 'Your verification is under review', 'Some account capabilities are paused while we review it.');
  else raise exception 'Unknown decision.'; end if;
  perform _vcase_event(p_case, case p_decision when 'approve' then 'verified' when 'reject' then 'rejected' when 'request_info' then 'info_requested' when 'suspend' then 'suspended' else p_decision end, jsonb_build_object('note', p_note, 'reason', p_reason));
  insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata) values (auth.uid(), 'VERIFICATION_' || upper(p_decision), 'verification_case', p_case, jsonb_build_object('note', p_note));
end $$;
grant execute on function verification_decide(uuid, text, text, text) to authenticated;

-- Expiry: documents and checks that have lapsed stop counting, and the person is told. Run daily (see supabase/README.md).
create or replace function verification_expire_and_remind() returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_exp int := 0; v_rem int := 0;
begin
  for r in select d.id, d.case_id, d.user_id, d.doc_type from verification_documents d where d.status = 'accepted' and d.expires_at < current_date loop
    update verification_documents set status = 'expired' where id = r.id;
    update verification_checks set status = 'expired', updated_at = now() where case_id = r.case_id and check_type = 'role_credential' and status = 'passed';
    update verification_cases set stage = 'info_requested', updated_at = now() where id = r.case_id and stage = 'verified';
    insert into verification_case_events (case_id, kind, detail) values (r.case_id, 'document_expired', jsonb_build_object('doc_type', r.doc_type));
    perform _notify(r.user_id, 'verification_expired', 'A document has expired', 'Upload a renewed ' || replace(r.doc_type, '_', ' ') || ' to keep your capabilities.');
    v_exp := v_exp + 1;
  end loop;
  update verification_checks set status = 'expired', updated_at = now() where status = 'passed' and expires_at < now();
  for r in select d.id, d.user_id, d.doc_type, d.expires_at from verification_documents d where d.status = 'accepted' and d.expires_at between current_date and current_date + 30
     and not exists (select 1 from notifications n where n.user_id = d.user_id and n.event_type = 'verification_expiring' and n.body like '%' || d.id::text || '%' and n.created_at > now() - interval '25 days') loop
    perform _notify(r.user_id, 'verification_expiring', 'A document expires soon', 'Your ' || replace(r.doc_type, '_', ' ') || ' expires on ' || r.expires_at || '. Renew it to avoid interruption. (ref ' || r.id::text || ')');
    v_rem := v_rem + 1;
  end loop;
  return jsonb_build_object('expired', v_exp, 'reminded', v_rem);
end $$;
revoke all on function verification_expire_and_remind() from public, anon, authenticated;
grant execute on function verification_expire_and_remind() to service_role;

-- Verified people's contact confirmation comes from Auth: a trigger records email/phone confirmation as a passed contact check.
create or replace function verification_note_contact(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update verification_checks set status = 'passed', provider = 'supabase_auth', completed_at = now(), updated_at = now() where user_id = p_user and check_type = 'contact' and status <> 'passed';
end $$;
revoke all on function verification_note_contact(uuid) from public, anon, authenticated;
grant execute on function verification_note_contact(uuid) to service_role;

-- ==== 0051_deposits_wallet_summary.sql
-- 0051: deposits and wallet visibility.
-- Money enters a wallet only through deposit_record(), which is callable by the server alone, requires the provider-verified flag,
-- is idempotent per provider reference, and posts through the ledger. Large or odd deposits are held for a finance operator.

create table if not exists virtual_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null,
  country text not null references countries(iso2),
  currency text not null references currencies(code),
  account_number text,
  bank_name text,
  account_name text,
  provider_ref text,
  status text not null default 'requested' check (status in ('requested','active','failed','closed')),
  created_at timestamptz not null default now(),
  unique (user_id, provider, currency)
);
alter table virtual_accounts enable row level security;
create policy virtual_accounts_own on virtual_accounts for select using (user_id = auth.uid());

create table if not exists deposit_settings (
  id boolean primary key default true check (id),
  review_threshold_minor bigint not null default 50000000 check (review_threshold_minor > 0),   -- 500,000 in major units
  daily_limit_minor bigint check (daily_limit_minor is null or daily_limit_minor > 0)
);
insert into deposit_settings default values on conflict do nothing;
alter table deposit_settings enable row level security;
create policy deposit_settings_read on deposit_settings for select using (auth.uid() is not null);

create table if not exists wallet_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  source text not null check (source in ('checkout','virtual_account','manual_adjustment')),
  provider text not null,
  provider_ref text not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('pending','held','credited','rejected')),
  hold_reason text,
  payer_name text,
  decided_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  credited_at timestamptz,
  unique (provider, provider_ref)
);
create index if not exists wallet_deposits_user_idx on wallet_deposits(user_id, created_at desc);
alter table wallet_deposits enable row level security;
create policy wallet_deposits_own on wallet_deposits for select using (user_id = auth.uid());

-- Server only. p_verified must be the result of the independent server-to-server verification, never the webhook body alone.
create or replace function deposit_record(p_provider text, p_ref text, p_user uuid, p_source text, p_amount bigint, p_currency text, p_verified boolean, p_payer text default null)
returns text language plpgsql security definer set search_path = public as $$
declare d wallet_deposits; s deposit_settings; v_today bigint; v_reason text; v_country text; v_cur_ok boolean;
begin
  if not coalesce(p_verified, false) then return 'not_verified'; end if;
  if p_source not in ('checkout','virtual_account') then raise exception 'Unknown deposit source.'; end if;
  select * into d from wallet_deposits where provider = p_provider and provider_ref = p_ref;
  if found then return case d.status when 'credited' then 'duplicate_ignored' else d.status end; end if;
  if not exists (select 1 from profiles where id = p_user) then return 'unknown_user'; end if;
  select * into s from deposit_settings;
  select coalesce(country, 'NG') into v_country from profiles where id = p_user;
  select exists (select 1 from currencies where code = p_currency and enabled) into v_cur_ok;
  if not v_cur_ok then v_reason := 'currency_not_enabled';
  elsif p_amount >= s.review_threshold_minor then v_reason := 'above_review_threshold';
  elsif s.daily_limit_minor is not null then
    select coalesce(sum(amount_minor), 0) into v_today from wallet_deposits where user_id = p_user and currency = p_currency and status = 'credited' and created_at > now() - interval '24 hours';
    if v_today + p_amount > s.daily_limit_minor then v_reason := 'daily_limit'; end if;
  end if;
  if v_reason is not null then
    insert into wallet_deposits (user_id, source, provider, provider_ref, amount_minor, currency, status, hold_reason, payer_name) values (p_user, p_source, p_provider, p_ref, p_amount, p_currency, 'held', v_reason, p_payer);
    perform _notify(p_user, 'deposit_held', 'Deposit under review', 'We received your deposit and are reviewing it before it appears in your wallet.');
    return 'held';
  end if;
  perform ledger_post_transfer('external_bank', 'user_available:' || p_user, p_amount, p_currency, 'wallet_topup', 'deposit:' || p_provider || ':' || p_ref, null, null, null, null, jsonb_build_object('provider', p_provider, 'reference', p_ref, 'source', p_source));
  insert into wallet_deposits (user_id, source, provider, provider_ref, amount_minor, currency, status, payer_name, credited_at) values (p_user, p_source, p_provider, p_ref, p_amount, p_currency, 'credited', p_payer, now());
  perform _notify(p_user, 'payment_settled', 'Deposit received', 'Your deposit was added to your wallet.');
  return 'credited';
end $$;
revoke all on function deposit_record(text, text, uuid, text, bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function deposit_record(text, text, uuid, text, bigint, text, boolean, text) to service_role;

-- A finance operator releases or rejects a held deposit. The ledger posts only on release.
create or replace function deposit_decide(p_deposit uuid, p_release boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare d wallet_deposits;
begin
  perform assert_staff(array['finance_operator']);
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  select * into d from wallet_deposits where id = p_deposit for update;
  if not found then raise exception 'Deposit not found.'; end if;
  if d.status <> 'held' then raise exception 'Only a held deposit can be decided.' using errcode = 'check_violation'; end if;
  if d.user_id = auth.uid() then raise exception 'You can''t decide a deposit to your own wallet.' using errcode = 'insufficient_privilege'; end if;
  if p_release then
    perform ledger_post_transfer('external_bank', 'user_available:' || d.user_id, d.amount_minor, d.currency, 'wallet_topup', 'deposit:' || d.provider || ':' || d.provider_ref, null, null, null, null, jsonb_build_object('provider', d.provider, 'reference', d.provider_ref, 'released_by', auth.uid()));
    update wallet_deposits set status = 'credited', credited_at = now(), decided_by = auth.uid() where id = p_deposit;
    perform _notify(d.user_id, 'payment_settled', 'Deposit received', 'Your deposit was added to your wallet.');
  else
    update wallet_deposits set status = 'rejected', decided_by = auth.uid() where id = p_deposit;
    perform _notify(d.user_id, 'deposit_rejected', 'Deposit not accepted', 'We could not accept a deposit. Support will contact you about returning the funds.');
  end if;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata) values (auth.uid(), case when p_release then 'DEPOSIT_RELEASED' else 'DEPOSIT_REJECTED' end, 'wallet_deposit', p_deposit, jsonb_build_object('note', p_note));
end $$;
grant execute on function deposit_decide(uuid, boolean, text) to authenticated;

create or replace function deposit_list_held(p_limit int default 50) returns setof wallet_deposits language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['finance_operator']);
  return query select * from wallet_deposits where status = 'held' order by created_at limit least(greatest(p_limit, 1), 200);
end $$;
grant execute on function deposit_list_held(int) to authenticated;

-- What a person sees: spendable money, money set aside, money in motion, and money tied up in open disputes.
create or replace function wallet_summary() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  return jsonb_build_object('balances', (select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'available_minor', b.available_minor, 'reserved_minor', b.reserved_minor, 'pending_minor', b.pending_minor)), '[]')
      from (select currency,
        coalesce(sum(case when account like 'user\_available:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as available_minor,
        coalesce(sum(case when account like 'user\_reserved:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as reserved_minor,
        coalesce(sum(case when account like 'user\_pending:%' escape '\' then case direction when 'credit' then amount_minor else -amount_minor end end), 0) as pending_minor
        from financial_ledger where user_id = v_uid and status = 'posted' group by currency) b),
    'pending_deposits', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'amount_minor', d.amount_minor, 'currency', d.currency, 'status', d.status, 'created_at', d.created_at)), '[]') from wallet_deposits d where d.user_id = v_uid and d.status in ('pending','held')),
    'pending_withdrawals', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'amount_minor', w.amount_minor, 'currency', w.currency, 'status', w.status, 'requested_at', w.requested_at)), '[]') from withdrawal_requests w where w.user_id = v_uid and w.status in ('requested','processing')),
    'under_dispute', (select coalesce(jsonb_agg(jsonb_build_object('dispute_id', x.id, 'ref', x.ref, 'amount_minor', x.amount_minor, 'currency', x.currency, 'status', x.status)), '[]')
      from disputes x join dispute_participants p on p.dispute_id = x.id and p.user_id = v_uid where x.status not in ('resolved','withdrawn','closed') and x.amount_minor is not null),
    'virtual_accounts', (select coalesce(jsonb_agg(jsonb_build_object('currency', a.currency, 'bank_name', a.bank_name, 'account_number', a.account_number, 'account_name', a.account_name)), '[]') from virtual_accounts a where a.user_id = v_uid and a.status = 'active'),
    'withdraw', capability_check(v_uid, 'withdraw'));
end $$;
grant execute on function wallet_summary() to authenticated;

-- Finance reconciliation: deposits the provider confirmed against what the ledger shows. Differences are listed, never auto-corrected.
create or replace function deposit_reconciliation(p_from timestamptz, p_to timestamptz) returns table (provider text, provider_ref text, user_id uuid, amount_minor bigint, currency text, deposit_status text, ledger_minor bigint, difference text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['finance_operator']);
  return query select d.provider, d.provider_ref, d.user_id, d.amount_minor, d.currency, d.status,
      coalesce((select sum(l.amount_minor) from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c'), 0)::bigint,
      case when d.status = 'credited' and not exists (select 1 from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c') then 'credited_without_ledger_entry'
           when d.status <> 'credited' and exists (select 1 from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c') then 'ledger_entry_without_credit'
           when d.status = 'credited' and (select sum(l.amount_minor) from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c') <> d.amount_minor then 'amount_mismatch'
           else null end
    from wallet_deposits d where d.created_at >= p_from and d.created_at < p_to
      and (d.status in ('credited','held') ) order by d.created_at;
end $$;
grant execute on function deposit_reconciliation(timestamptz, timestamptz) to authenticated;

-- ==== 0052_logistics_tracking.sql
-- 0052: shipment tracking with route-deviation detection.
-- Locations come only from the transporter's own device, are limited in who can read them, and are kept for a bounded time.
-- Nothing here invents a position: with no points, the app says "no location shared yet".

create table if not exists logistics_config (
  id boolean primary key default true check (id),
  deviation_threshold_m int not null default 1500 check (deviation_threshold_m between 100 and 50000),
  consecutive_points int not null default 2 check (consecutive_points between 1 and 10),
  stale_after_minutes int not null default 30 check (stale_after_minutes between 5 and 1440),
  max_accuracy_m int not null default 200 check (max_accuracy_m between 10 and 5000),
  min_interval_seconds int not null default 10 check (min_interval_seconds between 1 and 600),
  retention_days int not null default 30 check (retention_days between 1 and 365)
);
insert into logistics_config default values on conflict do nothing;
alter table logistics_config enable row level security;
create policy logistics_config_read on logistics_config for select using (auth.uid() is not null);

create table if not exists shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id) on delete cascade,
  transporter_id uuid not null references profiles(id),
  status text not null default 'assigned' check (status in ('assigned','picked_up','in_transit','arrived','delivered','cancelled')),
  origin_lat double precision, origin_lng double precision,
  dest_lat double precision, dest_lng double precision,
  planned_route jsonb,                        -- optional [[lat,lng],...] from a routing provider; without it a straight corridor is used
  last_point_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  check (origin_lat is null or origin_lat between -90 and 90), check (dest_lat is null or dest_lat between -90 and 90),
  check (origin_lng is null or origin_lng between -180 and 180), check (dest_lng is null or dest_lng between -180 and 180)
);
create table if not exists shipment_events (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references shipments(id) on delete cascade,
  actor_id uuid references profiles(id),
  kind text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists shipment_events_idx on shipment_events(shipment_id, created_at);
create trigger shipment_events_append_only before update or delete on shipment_events for each row execute function block_ledger_mutation();

create table if not exists tracking_points (
  id bigint generated always as identity primary key,
  shipment_id uuid not null references shipments(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy_m double precision,
  recorded_at timestamptz not null,
  received_at timestamptz not null default now(),
  off_route_m double precision
);
create index if not exists tracking_points_idx on tracking_points(shipment_id, recorded_at desc);

create table if not exists route_deviation_alerts (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references shipments(id) on delete cascade,
  kind text not null check (kind in ('off_route','stale')),
  distance_m double precision,
  status text not null default 'open' check (status in ('open','resolved')),
  note text,
  resolved_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists route_alerts_open_idx on route_deviation_alerts(status, created_at) where status = 'open';

alter table shipments enable row level security; alter table shipment_events enable row level security;
alter table tracking_points enable row level security; alter table route_deviation_alerts enable row level security;
create policy shipments_party_select on shipments for select using (transporter_id = auth.uid() or exists (select 1 from orders o where o.id = order_id and (o.buyer_id = auth.uid() or o.seller_id = auth.uid())));
create policy shipment_events_party_select on shipment_events for select using (exists (select 1 from shipments s join orders o on o.id = s.order_id where s.id = shipment_id and (s.transporter_id = auth.uid() or o.buyer_id = auth.uid() or o.seller_id = auth.uid())));
create policy tracking_points_transporter_select on tracking_points for select using (exists (select 1 from shipments s where s.id = shipment_id and s.transporter_id = auth.uid()));
-- Buyers read the latest point through shipment_view() only while the shipment is active; staff through a logged function.

-- ---- geometry ------------------------------------------------------------------------------------------------------------------
create or replace function geo_distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision) returns double precision language sql immutable as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))) $$;

-- Distance from a point to a segment, using a local flat projection (accurate to a few metres over the distances involved).
create or replace function geo_point_segment_m(plat double precision, plng double precision, alat double precision, alng double precision, blat double precision, blng double precision) returns double precision language plpgsql immutable as $$
declare kx double precision := 111320 * cos(radians(plat)); ky double precision := 110540; ax double precision; ay double precision; bx double precision; by_ double precision; dx double precision; dy double precision; t double precision;
begin
  ax := (alng - plng) * kx; ay := (alat - plat) * ky; bx := (blng - plng) * kx; by_ := (blat - plat) * ky;
  dx := bx - ax; dy := by_ - ay;
  if dx = 0 and dy = 0 then return sqrt(ax * ax + ay * ay); end if;
  t := greatest(0, least(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
  return sqrt(power(ax + t * dx, 2) + power(ay + t * dy, 2));
end $$;

create or replace function shipment_off_route_m(p_shipment uuid, p_lat double precision, p_lng double precision) returns double precision language plpgsql stable security definer set search_path = public as $$
declare s shipments; v_min double precision; i int; n int; a jsonb; b jsonb; d double precision;
begin
  select * into s from shipments where id = p_shipment;
  if s.planned_route is not null and jsonb_array_length(s.planned_route) >= 2 then
    n := jsonb_array_length(s.planned_route); v_min := null;
    for i in 0..n - 2 loop
      a := s.planned_route -> i; b := s.planned_route -> (i + 1);
      d := geo_point_segment_m(p_lat, p_lng, (a->>0)::double precision, (a->>1)::double precision, (b->>0)::double precision, (b->>1)::double precision);
      if v_min is null or d < v_min then v_min := d; end if;
    end loop;
    return v_min;
  end if;
  if s.origin_lat is null or s.dest_lat is null then return null; end if;      -- nothing to compare against: no alert is ever raised
  return geo_point_segment_m(p_lat, p_lng, s.origin_lat, s.origin_lng, s.dest_lat, s.dest_lng);
end $$;
revoke all on function shipment_off_route_m(uuid, double precision, double precision) from public, anon, authenticated;

-- ---- transporter side ------------------------------------------------------------------------------------------------------------------
create or replace function shipment_start(p_order uuid) returns shipments language plpgsql security definer set search_path = public as $$
declare o orders; s shipments; sp seller_profiles; cap jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  select * into o from orders where id = p_order;
  if not found or o.selected_delivery_agent_id is distinct from auth.uid() then raise exception 'You are not the transporter on this order.' using errcode = 'insufficient_privilege'; end if;
  if o.status not in ('FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK') then raise exception 'This order is not ready for shipping.' using errcode = 'check_violation'; end if;
  cap := capability_check(auth.uid(), 'receive_assignments');
  if not (cap->>'allowed')::boolean then raise exception 'Complete your transporter verification first.' using errcode = 'insufficient_privilege'; end if;
  select * into s from shipments where order_id = p_order;
  if found then return s; end if;
  select * into sp from seller_profiles where user_id = o.seller_id;
  insert into shipments (order_id, transporter_id, origin_lat, origin_lng, dest_lat, dest_lng) values (p_order, auth.uid(), sp.pickup_latitude, sp.pickup_longitude, o.delivery_latitude, o.delivery_longitude) returning * into s;
  insert into shipment_events (shipment_id, actor_id, kind) values (s.id, auth.uid(), 'assigned');
  return s;
end $$;
grant execute on function shipment_start(uuid) to authenticated;

create or replace function shipment_set_status(p_shipment uuid, p_status text, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare s shipments; v_buyer uuid; v_ok boolean;
begin
  select * into s from shipments where id = p_shipment for update;
  if not found or s.transporter_id <> auth.uid() then raise exception 'Shipment not found.' using errcode = 'insufficient_privilege'; end if;
  v_ok := (s.status, p_status) in (('assigned','picked_up'),('picked_up','in_transit'),('in_transit','arrived'));
  if not v_ok then raise exception 'A % shipment can''t move to %.', s.status, p_status using errcode = 'check_violation'; end if;
  update shipments set status = p_status, started_at = coalesce(started_at, case when p_status = 'picked_up' then now() end) where id = p_shipment;
  insert into shipment_events (shipment_id, actor_id, kind, detail) values (p_shipment, auth.uid(), p_status, jsonb_build_object('note', p_note));
  select buyer_id into v_buyer from orders where id = s.order_id;
  perform _notify(v_buyer, 'shipment_' || p_status, 'Shipment update', 'Your delivery is now: ' || replace(p_status, '_', ' ') || '.');
end $$;
grant execute on function shipment_set_status(uuid, text, text) to authenticated;

create or replace function shipment_record_point(p_shipment uuid, p_lat double precision, p_lng double precision, p_accuracy double precision, p_recorded_at timestamptz) returns text language plpgsql security definer set search_path = public as $$
declare s shipments; c logistics_config; v_off double precision; v_recent int; v_over int; v_buyer uuid;
begin
  select * into s from shipments where id = p_shipment for update;
  if not found or s.transporter_id <> auth.uid() then raise exception 'Shipment not found.' using errcode = 'insufficient_privilege'; end if;
  if s.status not in ('picked_up','in_transit') then return 'not_tracking'; end if;
  select * into c from logistics_config;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'That location is not valid.' using errcode = 'check_violation'; end if;
  if p_recorded_at > now() + interval '60 seconds' or p_recorded_at < now() - interval '10 minutes' then return 'rejected_time'; end if;
  if p_accuracy is null or p_accuracy > c.max_accuracy_m then return 'rejected_inaccurate'; end if;
  if s.last_point_at is not null and p_recorded_at < s.last_point_at + make_interval(secs => c.min_interval_seconds) then return 'rate_limited'; end if;
  v_off := shipment_off_route_m(p_shipment, p_lat, p_lng);
  insert into tracking_points (shipment_id, lat, lng, accuracy_m, recorded_at, off_route_m) values (p_shipment, p_lat, p_lng, p_accuracy, p_recorded_at, v_off);
  update shipments set last_point_at = p_recorded_at where id = p_shipment;
  -- Alert only after several consecutive points beyond the threshold (GPS noise), and at most one open alert at a time.
  select count(*) filter (where off_route_m > c.deviation_threshold_m) into v_over from (select off_route_m from tracking_points where shipment_id = p_shipment order by id desc limit c.consecutive_points) t;
  select count(*) into v_recent from tracking_points where shipment_id = p_shipment;
  if v_recent >= c.consecutive_points and v_over = c.consecutive_points and not exists (select 1 from route_deviation_alerts where shipment_id = p_shipment and kind = 'off_route' and status = 'open') then
    insert into route_deviation_alerts (shipment_id, kind, distance_m) values (p_shipment, 'off_route', v_off);
    insert into shipment_events (shipment_id, kind, detail) values (p_shipment, 'off_route_alert', jsonb_build_object('distance_m', round(v_off::numeric)));
    select buyer_id into v_buyer from orders where id = s.order_id;
    perform _notify(v_buyer, 'shipment_route_check', 'We are checking your delivery route', 'The delivery looks different from the planned route. Our team is checking; no action is needed from you yet.');
    return 'recorded_alert';
  end if;
  return 'recorded';
end $$;
grant execute on function shipment_record_point(uuid, double precision, double precision, double precision, timestamptz) to authenticated;

-- ---- what the parties see --------------------------------------------------------------------------------------------------------------
create or replace function shipment_view(p_order uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare s shipments; o orders; v_uid uuid := auth.uid(); v_pt record; v_active boolean; v_live boolean;
begin
  select * into o from orders where id = p_order;
  if not found or v_uid is null or not (v_uid = o.buyer_id or v_uid = o.seller_id or v_uid = o.selected_delivery_agent_id) then
    raise exception 'Order not found.' using errcode = 'insufficient_privilege';
  end if;
  select * into s from shipments where order_id = p_order;
  if not found then return jsonb_build_object('tracking', 'none'); end if;
  v_active := s.status in ('picked_up','in_transit','arrived');
  v_live := v_active and (v_uid = o.buyer_id or v_uid = s.transporter_id);          -- the seller sees progress, not the live position
  select lat, lng, accuracy_m, recorded_at into v_pt from tracking_points where shipment_id = s.id order by recorded_at desc, id desc limit 1;
  return jsonb_build_object('tracking', case when v_pt is null then 'no_location_yet' else 'available' end, 'shipment_id', s.id, 'status', s.status, 'dest', case when v_uid = o.buyer_id or v_uid = s.transporter_id then jsonb_build_object('lat', s.dest_lat, 'lng', s.dest_lng) end,
    'last_location', case when v_live and v_pt.lat is not null then jsonb_build_object('lat', v_pt.lat, 'lng', v_pt.lng, 'accuracy_m', v_pt.accuracy_m, 'recorded_at', v_pt.recorded_at) end,
    'stale', v_active and s.last_point_at is not null and s.last_point_at < now() - make_interval(mins => (select stale_after_minutes from logistics_config)),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at) order by e.created_at), '[]') from shipment_events e where e.shipment_id = s.id and e.kind in ('assigned','picked_up','in_transit','arrived')));
end $$;
grant execute on function shipment_view(uuid) to authenticated;

-- ---- operations ------------------------------------------------------------------------------------------------------------------------
create or replace function shipment_check_stale() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_mins int;
begin
  select stale_after_minutes into v_mins from logistics_config;
  for r in select s.id from shipments s where s.status = 'in_transit' and coalesce(s.last_point_at, s.started_at) < now() - make_interval(mins => v_mins)
     and not exists (select 1 from route_deviation_alerts a where a.shipment_id = s.id and a.kind = 'stale' and a.status = 'open') loop
    insert into route_deviation_alerts (shipment_id, kind) values (r.id, 'stale');
    insert into shipment_events (shipment_id, kind) values (r.id, 'stale_alert');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function shipment_check_stale() from public, anon, authenticated;
grant execute on function shipment_check_stale() to service_role;

create or replace function shipment_purge_old_points() returns int language plpgsql security definer set search_path = public as $$
declare n int; v_days int;
begin
  select retention_days into v_days from logistics_config;
  delete from tracking_points p using shipments s where p.shipment_id = s.id and s.status in ('delivered','cancelled') and coalesce(s.ended_at, s.created_at) < now() - make_interval(days => v_days);
  get diagnostics n = row_count; return n;
end $$;
revoke all on function shipment_purge_old_points() from public, anon, authenticated;
grant execute on function shipment_purge_old_points() to service_role;

-- A delivered order closes its shipment; the points then stop being visible to buyers and are purged after the retention period.
create or replace function shipment_close_on_order() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('DELIVERED_PENDING_REVIEW','SETTLED','CLOSED','REFUNDED','RESOLVED') and old.status is distinct from new.status then
    update shipments set status = 'delivered', ended_at = coalesce(ended_at, now()) where order_id = new.id and status not in ('delivered','cancelled');
  end if;
  return new;
end $$;
create trigger orders_close_shipment after update of status on orders for each row execute function shipment_close_on_order();

create or replace function logistics_alerts_list(p_status text default 'open', p_limit int default 50) returns table (id uuid, shipment_id uuid, order_id uuid, kind text, distance_m double precision, status text, created_at timestamptz, shipment_status text, last_point_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['logistics_operator']);
  return query select a.id, a.shipment_id, s.order_id, a.kind, a.distance_m, a.status, a.created_at, s.status, s.last_point_at from route_deviation_alerts a join shipments s on s.id = a.shipment_id where a.status = p_status order by a.created_at desc limit least(greatest(p_limit, 1), 200);
end $$;
grant execute on function logistics_alerts_list(text, int) to authenticated;

create or replace function logistics_alert_resolve(p_alert uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff(array['logistics_operator']);
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  update route_deviation_alerts set status = 'resolved', note = p_note, resolved_by = auth.uid(), resolved_at = now() where id = p_alert and status = 'open';
  if not found then raise exception 'Open alert not found.'; end if;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata) values (auth.uid(), 'LOGISTICS_ALERT_RESOLVED', 'route_deviation_alert', p_alert, jsonb_build_object('note', p_note));
end $$;
grant execute on function logistics_alert_resolve(uuid, text) to authenticated;

-- Staff see a trail only with a stated purpose; every look is logged.
create or replace function shipment_staff_trail(p_shipment uuid, p_purpose text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff(array['logistics_operator','dispute_mediator']);
  if char_length(trim(coalesce(p_purpose, ''))) < 5 then raise exception 'State why you need the location trail.'; end if;
  perform log_sensitive_access('view_location', 'shipment', p_shipment, null, p_purpose);
  return jsonb_build_object('points', (select coalesce(jsonb_agg(jsonb_build_object('lat', lat, 'lng', lng, 'accuracy_m', accuracy_m, 'at', recorded_at, 'off_route_m', off_route_m) order by recorded_at), '[]') from tracking_points where shipment_id = p_shipment));
end $$;
grant execute on function shipment_staff_trail(uuid, text) to authenticated;

