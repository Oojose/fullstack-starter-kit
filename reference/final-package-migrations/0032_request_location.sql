-- 0032 — geocoded sourcing request location (spec §34). The market is still what Sourcers are matched on; a located request without a market is mapped to the nearest one.
alter table sourcing_requests
  add column if not exists location_text text,
  add column if not exists location_lat double precision check (location_lat is null or location_lat between -90 and 90),
  add column if not exists location_lng double precision check (location_lng is null or location_lng between -180 and 180),
  add column if not exists market_auto_resolved boolean not null default false;
