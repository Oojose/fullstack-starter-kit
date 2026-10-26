-- Tracks whether distance/duration came from a real routing API or the honest estimated
-- fallback, so the UI can label it correctly instead of implying false precision.
alter table orders
  add column distance_source text check (distance_source in ('routed', 'estimated')),
  add column route_duration_minutes integer;
