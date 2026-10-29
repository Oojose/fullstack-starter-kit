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
