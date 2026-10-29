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
