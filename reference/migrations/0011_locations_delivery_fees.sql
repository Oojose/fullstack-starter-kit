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
