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
