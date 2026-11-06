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
