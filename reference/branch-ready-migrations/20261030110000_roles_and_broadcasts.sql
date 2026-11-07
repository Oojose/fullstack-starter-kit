-- Item 2: one person can hold several roles; buyers broadcast what they need and the first matching seller/sourcer to accept wins.
-- Apply AFTER 20261030090000 (pickup privacy) and 20261030100000 (catalogue: orders.category, seller/sourcer offerings). Idempotent where possible.
-- NOT RUN against a live database when written (no Postgres available to the author): apply on a Supabase branch and run the checks at the bottom.
--
-- Design notes
--  * Roles: profiles.role stays the ACTIVE role, so every existing RLS policy and Edge Function keeps working unchanged. A new table, profile_roles,
--    lists the roles a person holds, and switch_my_role() changes the active one. profiles_guard still blocks self-promotion: you can only switch to a
--    role you hold, and holding one is written only by add_my_role() / the signup trigger.
--  * Broadcasts: a buyer states what they need, the MOST they will pay per unit, and where. Matching sellers/sourcers are notified. The first one to
--    accept at or under the limit wins: one UPDATE flips status open -> claimed, so only one claim can ever succeed. A seller's claim creates the order
--    (SUBMITTED, terms accepted) so the buyer's next step is to pay. A sourcer's claim reserves the buyer's chosen sourcer; the buyer then confirms the
--    Sourcer request (which reserves the budget from their wallet).
--  * Privacy: sellers/sourcers never see the buyer's coordinates or name through a broadcast (no direct table access; only my_broadcast_feed()).

-- ============================================================ A. roles a person holds
create table if not exists profile_roles (
  user_id uuid not null references profiles(id) on delete cascade,
  role user_role not null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
GRANT SELECT ON public.profile_roles TO authenticated;
GRANT ALL ON public.profile_roles TO service_role;

alter table profile_roles enable row level security;
drop policy if exists profile_roles_select_own on profile_roles;
create policy profile_roles_select_own on profile_roles for select using (user_id = auth.uid());
revoke insert, update, delete on profile_roles from authenticated, anon;
insert into profile_roles (user_id, role) select id, role from profiles on conflict do nothing;

create or replace function profiles_hold_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profile_roles (user_id, role) values (new.id, new.role) on conflict do nothing;
  return new;
end $$;
drop trigger if exists profiles_hold_role_trg on profiles;
create trigger profiles_hold_role_trg after insert or update of role on profiles for each row execute function profiles_hold_role();

-- Same protections as migration 0050 (guards apply to direct writes by signed-in users only, so verification decisions made by server functions still work),
-- except that a person may switch to a role they hold. (Corrected 30 Oct: the first draft dropped the current_user test; 20261030130000 re-applies this for anyone who ran it.)
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated', 'anon') and not caller_is_platform_admin() then
    if new.is_platform_admin is distinct from old.is_platform_admin or new.verification_status is distinct from old.verification_status then
      raise exception 'Only TES operations can change admin access or verification.' using errcode = 'insufficient_privilege';
    end if;
    if new.role is distinct from old.role and not exists (select 1 from profile_roles where user_id = old.id and role = new.role) then
      raise exception 'You can only switch to a role you hold.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

create or replace function my_roles() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(role::text order by role::text), '{}'::text[]) from profile_roles where user_id = auth.uid();
$$;

create or replace function add_my_role(p_role text) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_role user_role; v_name text;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if p_role not in ('buyer', 'seller', 'agent', 'sourcer') then raise exception 'Unknown role.'; end if;
  v_role := p_role::user_role;
  select display_name into v_name from profiles where id = v_uid;
  insert into profile_roles (user_id, role) values (v_uid, v_role) on conflict do nothing;
  -- The role's own profile row, so its screens work straight away. A Sourcer completes their profile on the Profile screen.
  if v_role = 'buyer' then insert into buyer_profiles (user_id, buyer_name) values (v_uid, v_name) on conflict do nothing;
  elsif v_role = 'seller' then insert into seller_profiles (user_id, business_name) values (v_uid, v_name) on conflict do nothing;
  elsif v_role = 'agent' then insert into agent_profiles (user_id, display_name) values (v_uid, v_name) on conflict do nothing;
  end if;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'ROLE_ADDED', 'profile', v_uid, jsonb_build_object('role', p_role));
end $$;

create or replace function switch_my_role(p_role text) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if p_role not in ('buyer', 'seller', 'agent', 'sourcer') then raise exception 'Unknown role.'; end if;
  if not exists (select 1 from profile_roles where user_id = v_uid and role = p_role::user_role) then raise exception 'Add this role to your account first.'; end if;
  update profiles set role = p_role::user_role where id = v_uid;
end $$;

-- ============================================================ B. helpers
create or replace function _km(lat1 double precision, lon1 double precision, lat2 double precision, lon2 double precision) returns double precision language sql immutable as $$
  select 2 * 6371 * asin(least(1, sqrt(power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2))));
$$;

-- Does someone who lists these categories / own-words offerings cover this request? (Mirrors coversRequest() in src/shared/catalog.ts.)
create or replace function _category_covers(offered text[], offerings text[], cat text, item text) returns boolean language sql immutable as $$
  select cat = any (coalesce(offered, '{}'::text[]))
      or cat in ('other', 'general')
      or 'general' = any (coalesce(offered, '{}'::text[]))
      or 'other' = any (coalesce(offered, '{}'::text[]))
      or (length(coalesce(item, '')) > 2 and exists (
            select 1 from unnest(coalesce(offerings, '{}'::text[])) o
            where length(o) > 2 and (lower(item) like '%' || lower(o) || '%' or lower(o) like '%' || lower(item) || '%')));
$$;

-- ============================================================ C. broadcasts
create table if not exists order_broadcasts (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references profiles(id) on delete cascade,
  item_summary text not null check (length(item_summary) between 2 and 300),
  category text not null default 'other',
  quantity numeric not null check (quantity > 0),
  unit text check (unit is null or length(unit) <= 30),
  max_unit_price numeric not null check (max_unit_price > 0),
  currency text not null default 'NGN',
  country text not null default 'NG',
  state text, city text not null,
  delivery_latitude double precision, delivery_longitude double precision,
  radius_km numeric not null default 25 check (radius_km between 5 and 200),
  details text check (details is null or length(details) <= 1000),
  audience text not null default 'sellers' check (audience in ('sellers', 'sourcers', 'both')),
  invited_only boolean not null default false,
  rail text not null default 'bank_transfer' check (rail in ('bank_transfer', 'card', 'mobile_money')),
  status text not null default 'open' check (status in ('open', 'claimed', 'expired', 'cancelled')),
  expires_at timestamptz not null,
  claimed_by uuid references profiles(id), claimed_role text check (claimed_role in ('seller', 'sourcer')),
  claimed_unit_price numeric, claimed_at timestamptz,
  order_id uuid references orders(id),
  created_at timestamptz not null default now()
);
GRANT SELECT ON public.order_broadcasts TO authenticated;
GRANT ALL ON public.order_broadcasts TO service_role;

create index if not exists order_broadcasts_buyer_idx on order_broadcasts (buyer_id, created_at desc);
create index if not exists order_broadcasts_open_idx on order_broadcasts (expires_at) where status = 'open';

create table if not exists broadcast_recipients (
  broadcast_id uuid not null references order_broadcasts(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('seller', 'sourcer')),
  outcome text not null default 'notified' check (outcome in ('notified', 'claimed', 'lost', 'declined')),
  notified_at timestamptz not null default now(),
  primary key (broadcast_id, user_id, role)
);
GRANT SELECT ON public.broadcast_recipients TO authenticated;
GRANT ALL ON public.broadcast_recipients TO service_role;

create index if not exists broadcast_recipients_user_idx on broadcast_recipients (user_id, outcome);

alter table order_broadcasts enable row level security;
alter table broadcast_recipients enable row level security;
drop policy if exists order_broadcasts_select_buyer on order_broadcasts;
create policy order_broadcasts_select_buyer on order_broadcasts for select using (buyer_id = auth.uid());
drop policy if exists broadcast_recipients_select_own on broadcast_recipients;
create policy broadcast_recipients_select_own on broadcast_recipients for select using (user_id = auth.uid());
revoke insert, update, delete on order_broadcasts, broadcast_recipients from authenticated, anon;   -- every write goes through the functions below

-- Expire open requests whose time ran out, tell the buyer, and release the recipients. Called by every broadcast function (cheap); also safe to schedule.
create or replace function _sweep_broadcasts() returns void language plpgsql security definer set search_path = public as $$
begin
  with ex as (
    update order_broadcasts set status = 'expired' where status = 'open' and expires_at <= now() returning id, buyer_id, item_summary
  )
  insert into notifications (user_id, event_type, title, body)
    select buyer_id, 'broadcast_expired', 'No one took your request', left(item_summary, 80) || ' — nobody accepted in time. You can send it again or choose a seller.' from ex;
  update broadcast_recipients r set outcome = 'lost' from order_broadcasts b where r.broadcast_id = b.id and b.status in ('expired', 'cancelled') and r.outcome = 'notified';
end $$;

-- ---------------------------------------------------------------- the popup: who could take this? (names only — never coordinates)
create or replace function broadcast_candidates(p_city text, p_state text, p_category text, p_item text, p_radius numeric default 25, p_lat double precision default null, p_lng double precision default null)
returns table (user_id uuid, kind text, name text, city text, trust_score numeric, on_time_rate numeric, verified boolean, traded_before boolean, orders_together int, in_area boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_city text := lower(trim(coalesce(p_city, ''))); v_cat text := coalesce(nullif(p_category, ''), 'other');
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  return query
  with sellers as (
    select s.user_id as uid, 'seller'::text as kind, s.business_name as nm, s.pickup_city as cty, s.trust_score as ts, s.on_time_rate as otr, (s.verification_status = 'verified') as ver,
      (lower(trim(coalesce(s.pickup_city, ''))) = v_city or (s.pickup_latitude is not null and p_lat is not null and _km(s.pickup_latitude, s.pickup_longitude, p_lat, p_lng) <= coalesce(p_radius, 25))) as inarea,
      (select count(*) from orders o where o.buyer_id = v_uid and o.seller_id = s.user_id and o.status in ('SETTLED', 'CLOSED'))::int as together
    from seller_profiles s
    where s.user_id <> v_uid and _category_covers(s.categories, s.offerings, v_cat, p_item)
  ), sourcers as (
    select c.user_id as uid, 'sourcer'::text as kind, c.display_name as nm,
      (select a.city from sourcer_service_areas a where a.sourcer_id = c.user_id and lower(coalesce(a.city, '')) = v_city limit 1) as cty,
      null::numeric as ts, null::numeric as otr, (c.verification_status = 'verified') as ver,
      exists (select 1 from sourcer_service_areas a where a.sourcer_id = c.user_id and (lower(coalesce(a.city, '')) = v_city or (a.city is null and p_state is not null and lower(a.state) = lower(p_state)))) as inarea,
      0 as together
    from sourcer_profiles c
    where c.user_id <> v_uid and c.is_available and c.verification_status not in ('rejected', 'suspended') and _category_covers(c.categories, c.offerings, v_cat, p_item)
  ), allc as (select * from sellers union all select * from sourcers)
  select a.uid, a.kind, a.nm, a.cty, a.ts, a.otr, a.ver, a.together > 0, a.together, a.inarea
  from allc a
  where a.inarea or a.together > 0                                    -- in the area, OR someone you've traded with before
  order by (a.together > 0) desc, a.ver desc, coalesce(a.ts, 0) desc, a.nm
  limit 40;
end $$;

-- ---------------------------------------------------------------- create
create or replace function create_broadcast(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_id uuid; v_item text; v_cat text; v_qty numeric; v_max numeric; v_city text; v_state text; v_country text; v_lat double precision; v_lng double precision;
  v_radius numeric; v_aud text; v_mins int; v_rail text; v_cur text; v_unit text; v_invites uuid[]; v_cnt int; v_n int;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'buyer') then raise exception 'Switch to your buyer role to place an order.'; end if;
  perform _sweep_broadcasts();
  v_item := left(regexp_replace(trim(coalesce(p->>'itemSummary', '')), '\s+', ' ', 'g'), 300);
  if length(v_item) < 2 then raise exception 'Say what you need.'; end if;
  v_cat := coalesce(nullif(p->>'category', ''), 'other');
  if not exists (select 1 from category_schemas where id = v_cat and is_active) then v_cat := 'other'; end if;
  v_qty := nullif(p->>'quantity', '')::numeric; v_max := nullif(p->>'maxUnitPrice', '')::numeric;
  if v_qty is null or v_qty <= 0 then raise exception 'Enter how many you need.'; end if;
  if v_max is null or v_max <= 0 then raise exception 'Enter the most you will pay per unit, so sellers can accept straight away.'; end if;
  v_city := left(trim(coalesce(p->>'city', '')), 80);
  if length(v_city) < 2 then raise exception 'Say which city it should be delivered to.'; end if;
  v_state := nullif(left(trim(coalesce(p->>'state', '')), 80), '');
  v_country := upper(coalesce(nullif(p->>'country', ''), 'NG'));
  v_lat := nullif(p->>'latitude', '')::double precision; v_lng := nullif(p->>'longitude', '')::double precision;
  if (v_lat is not null and (v_lat < -90 or v_lat > 90)) or (v_lng is not null and (v_lng < -180 or v_lng > 180)) or ((v_lat is null) <> (v_lng is null)) then raise exception 'That location isn''t valid.'; end if;
  v_radius := least(200, greatest(5, coalesce(nullif(p->>'radiusKm', '')::numeric, 25)));
  v_aud := coalesce(nullif(p->>'audience', ''), 'sellers');
  if v_aud not in ('sellers', 'sourcers', 'both') then raise exception 'Unknown audience.'; end if;
  v_mins := least(1440, greatest(5, coalesce(nullif(p->>'expiresInMinutes', '')::int, 30)));
  v_rail := coalesce(nullif(p->>'rail', ''), 'bank_transfer');
  if v_rail not in ('bank_transfer', 'card', 'mobile_money') then raise exception 'Unknown payment method.'; end if;
  v_cur := upper(coalesce(nullif(p->>'currency', ''), 'NGN'));
  v_unit := nullif(left(trim(coalesce(p->>'unit', '')), 30), '');
  select count(*) into v_cnt from order_broadcasts where buyer_id = v_uid and status = 'open';
  if v_cnt >= 10 then raise exception 'You already have 10 open requests. Cancel one first.'; end if;
  select count(*) into v_cnt from order_broadcasts where buyer_id = v_uid and created_at > now() - interval '1 hour';
  if v_cnt >= 30 then raise exception 'Too many requests this hour. Please wait a little.'; end if;
  v_invites := array(select x::uuid from jsonb_array_elements_text(coalesce(p->'inviteUserIds', '[]'::jsonb)) x);

  insert into order_broadcasts (buyer_id, item_summary, category, quantity, unit, max_unit_price, currency, country, state, city, delivery_latitude, delivery_longitude, radius_km, details, audience, invited_only, rail, expires_at)
  values (v_uid, v_item, v_cat, v_qty, v_unit, v_max, v_cur, v_country, v_state, v_city, v_lat, v_lng, v_radius, nullif(left(trim(coalesce(p->>'details', '')), 1000), ''), v_aud, cardinality(v_invites) > 0, v_rail, now() + make_interval(mins => v_mins))
  returning id into v_id;

  if cardinality(v_invites) > 0 then
    -- the buyer chose these people from the popup
    insert into broadcast_recipients (broadcast_id, user_id, role)
      select v_id, s.user_id, 'seller' from seller_profiles s where s.user_id = any (v_invites) and s.user_id <> v_uid and v_aud in ('sellers', 'both') on conflict do nothing;
    insert into broadcast_recipients (broadcast_id, user_id, role)
      select v_id, c.user_id, 'sourcer' from sourcer_profiles c where c.user_id = any (v_invites) and c.user_id <> v_uid and v_aud in ('sourcers', 'both') on conflict do nothing;
  else
    -- everyone registered in the area who covers the category (best-rated first, capped so one request cannot spam the whole platform)
    insert into broadcast_recipients (broadcast_id, user_id, role)
      select v_id, s.user_id, 'seller' from seller_profiles s
      where v_aud in ('sellers', 'both') and s.user_id <> v_uid
        and (lower(trim(coalesce(s.pickup_city, ''))) = lower(v_city) or (s.pickup_latitude is not null and v_lat is not null and _km(s.pickup_latitude, s.pickup_longitude, v_lat, v_lng) <= v_radius))
        and _category_covers(s.categories, s.offerings, v_cat, v_item)
      order by s.trust_score desc limit 100
      on conflict do nothing;
    insert into broadcast_recipients (broadcast_id, user_id, role)
      select v_id, c.user_id, 'sourcer' from sourcer_profiles c
      where v_aud in ('sourcers', 'both') and c.user_id <> v_uid and c.is_available and c.verification_status not in ('rejected', 'suspended')
        and exists (select 1 from sourcer_service_areas a where a.sourcer_id = c.user_id and a.country = v_country
                    and (lower(coalesce(a.city, '')) = lower(v_city) or (a.city is null and v_state is not null and lower(a.state) = lower(v_state))))
        and _category_covers(c.categories, c.offerings, v_cat, v_item)
      limit 50
      on conflict do nothing;
  end if;

  select count(*) into v_n from broadcast_recipients where broadcast_id = v_id;
  if v_n = 0 then
    update order_broadcasts set status = 'expired' where id = v_id;
    return jsonb_build_object('id', v_id, 'recipients', 0);
  end if;

  insert into notifications (user_id, event_type, title, body)
    select distinct r.user_id, 'broadcast_new', 'New request nearby: ' || left(v_item, 60),
           v_qty::text || coalesce(' ' || v_unit, '') || ' wanted in ' || v_city || ' — up to ' || v_max::text || ' ' || v_cur || ' each. First to accept gets it.'
    from broadcast_recipients r where r.broadcast_id = v_id;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'BROADCAST_CREATED', 'broadcast', v_id, jsonb_build_object('recipients', v_n, 'category', v_cat));
  return jsonb_build_object('id', v_id, 'recipients', v_n);
end $$;

-- ---------------------------------------------------------------- what a seller / sourcer sees (no buyer identity, no coordinates)
create or replace function my_broadcast_feed() returns table (
  broadcast_id uuid, role text, item_summary text, category text, quantity numeric, unit text, max_unit_price numeric, currency text, city text, state text, details text,
  expires_at timestamptz, created_at timestamptz, outcome text, status text, claimed_unit_price numeric, order_id uuid)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_role text;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select p.role::text into v_role from profiles p where p.id = v_uid;
  perform _sweep_broadcasts();
  return query
    select b.id, r.role, b.item_summary, b.category, b.quantity, b.unit, b.max_unit_price, b.currency, b.city, b.state, b.details, b.expires_at, b.created_at, r.outcome, b.status,
           case when b.claimed_by = v_uid then b.claimed_unit_price else null end,
           case when b.claimed_by = v_uid then b.order_id else null end
    from broadcast_recipients r join order_broadcasts b on b.id = r.broadcast_id
    where r.user_id = v_uid and r.role = v_role
      and (b.status = 'open' or b.created_at > now() - interval '7 days')
    order by (b.status = 'open') desc, b.created_at desc
    limit 100;
end $$;

-- ---------------------------------------------------------------- the buyer's own list
create or replace function my_broadcasts() returns table (
  id uuid, item_summary text, category text, quantity numeric, unit text, max_unit_price numeric, currency text, city text, status text, expires_at timestamptz, created_at timestamptz,
  recipients int, claimed_role text, claimed_by uuid, claimed_name text, claimed_unit_price numeric, order_id uuid)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  perform _sweep_broadcasts();
  return query
    select b.id, b.item_summary, b.category, b.quantity, b.unit, b.max_unit_price, b.currency, b.city, b.status, b.expires_at, b.created_at,
           (select count(*)::int from broadcast_recipients r where r.broadcast_id = b.id), b.claimed_role, b.claimed_by,
           coalesce((select sp.business_name from seller_profiles sp where sp.user_id = b.claimed_by and b.claimed_role = 'seller'),
                    (select c.display_name from sourcer_profiles c where c.user_id = b.claimed_by and b.claimed_role = 'sourcer')),
           b.claimed_unit_price, b.order_id
    from order_broadcasts b where b.buyer_id = v_uid order by b.created_at desc limit 50;
end $$;

create or replace function cancel_broadcast(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  update order_broadcasts set status = 'cancelled' where id = p_id and buyer_id = v_uid and status = 'open';
  if not found then raise exception 'This request can no longer be cancelled.'; end if;
  update broadcast_recipients set outcome = 'lost' where broadcast_id = p_id and outcome = 'notified';
end $$;

-- ---------------------------------------------------------------- fastest finger
create or replace function claim_broadcast(p_id uuid, p_unit_price numeric default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_role text; v_b order_broadcasts%rowtype; v_price numeric; v_order uuid; v_comm numeric; v_total numeric; v_name text;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select p.role::text into v_role from profiles p where p.id = v_uid;
  if v_role not in ('seller', 'sourcer') then raise exception 'Switch to your seller or sourcer role to respond.'; end if;
  perform _sweep_broadcasts();
  if not exists (select 1 from broadcast_recipients where broadcast_id = p_id and user_id = v_uid and role = v_role) then raise exception 'This request wasn''t sent to you.'; end if;
  select * into v_b from order_broadcasts where id = p_id;
  v_price := coalesce(p_unit_price, v_b.max_unit_price);
  if v_price <= 0 or v_price > v_b.max_unit_price then raise exception 'Your price must be above 0 and no more than the buyer''s limit (% %).', v_b.max_unit_price, v_b.currency; end if;

  -- Exactly one caller can win this UPDATE (row lock + the status check); everyone else gets zero rows.
  update order_broadcasts set status = 'claimed', claimed_by = v_uid, claimed_role = v_role, claimed_unit_price = v_price, claimed_at = now()
    where id = p_id and status = 'open' and expires_at > now() returning * into v_b;
  if not found then raise exception 'TAKEN: someone else responded first, or the request has closed.'; end if;
  update broadcast_recipients set outcome = case when user_id = v_uid and role = v_role then 'claimed' else 'lost' end where broadcast_id = p_id and outcome = 'notified';

  if v_role = 'seller' then
    select commission_pct into v_comm from platform_commission_configs where is_active limit 1;
    v_comm := coalesce(v_comm, 5.0);
    v_total := v_b.quantity * v_price;
    insert into orders (buyer_id, seller_id, status, currency, subtotal, total, item_summary, category, platform_commission_pct, terms_accepted_at, accepted_at)
      values (v_b.buyer_id, v_uid, 'SUBMITTED', v_b.currency, v_total, v_total, v_b.item_summary, v_b.category, v_comm, now(), now()) returning id into v_order;
    insert into order_items (order_id, description, quantity, unit_price, currency) values (v_order, v_b.item_summary, v_b.quantity, v_price, v_b.currency);
    insert into payments (order_id, payer_id, payee_id, rail, amount, currency, status) values (v_order, v_b.buyer_id, v_uid, v_b.rail::payment_rail, v_total, v_b.currency, 'pending');
    update order_broadcasts set order_id = v_order where id = p_id;
    insert into order_events (order_id, actor_user_id, event_type, from_status, to_status, metadata) values (v_order, v_uid, 'ORDER_FROM_BROADCAST', null, 'SUBMITTED', jsonb_build_object('broadcast', p_id));
    insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'BROADCAST_CLAIMED', 'order', v_order, jsonb_build_object('broadcast', p_id, 'unitPrice', v_price));
    select business_name into v_name from seller_profiles where user_id = v_uid;
    insert into notifications (user_id, event_type, title, body, related_order_id)
      values (v_b.buyer_id, 'broadcast_claimed', 'A seller accepted your request — pay to start', coalesce(v_name, 'A seller') || ' will supply ' || v_b.item_summary || ' at ' || v_price::text || ' ' || v_b.currency || ' each. Pay now to lock the order in.', v_order);
  else
    select display_name into v_name from sourcer_profiles where user_id = v_uid;
    insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'BROADCAST_CLAIMED', 'broadcast', p_id, jsonb_build_object('role', 'sourcer'));
    insert into notifications (user_id, event_type, title, body)
      values (v_b.buyer_id, 'broadcast_claimed', 'A Sourcer will take your request', coalesce(v_name, 'A Sourcer') || ' can find ' || v_b.item_summary || '. Confirm the Sourcer request to start (your budget is reserved from your wallet).');
  end if;
  return jsonb_build_object('ok', true, 'role', v_role, 'orderId', v_order, 'unitPrice', v_price);
end $$;

-- ---------------------------------------------------------------- permissions
do $$
declare f text;
begin
  foreach f in array array[
    'my_roles()', 'add_my_role(text)', 'switch_my_role(text)', 'broadcast_candidates(text,text,text,text,numeric,double precision,double precision)',
    'create_broadcast(jsonb)', 'my_broadcast_feed()', 'my_broadcasts()', 'cancel_broadcast(uuid)', 'claim_broadcast(uuid,numeric)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  revoke all on function public._sweep_broadcasts() from public, anon, authenticated;   -- internal; called only from the functions above
  grant execute on function public._sweep_broadcasts() to service_role;
end $$;

-- ---------------------------------------------------------------- checks (run on a branch, as signed-in users)
--  1. select my_roles();                                             -- your roles
--  2. select add_my_role('seller'); select switch_my_role('seller'); -- then profiles.role = 'seller'
--  3. update profiles set role = 'agent' where id = auth.uid();      -- expect: "You can only switch to a role you hold." (if you don't hold agent)
--  4. As a buyer: select create_broadcast('{"itemSummary":"20 bags of cement","category":"building","quantity":20,"maxUnitPrice":9500,"city":"Benin City","state":"Edo"}');
--  5. As two different sellers in Benin City who list "building": call claim_broadcast(<id>) from both at the same moment — exactly one succeeds, the other gets "TAKEN".
--  6. As the winning seller: the buyer has a SUBMITTED order with terms accepted; the buyer's next step is to pay.
--  7. As a seller: select * from my_broadcast_feed(); -- no buyer name, no coordinates in the columns.
-- Rollback: drop function claim_broadcast, cancel_broadcast, my_broadcasts, my_broadcast_feed, create_broadcast, broadcast_candidates, _sweep_broadcasts, switch_my_role, add_my_role, my_roles cascade;
--           drop table broadcast_recipients, order_broadcasts, profile_roles;  (and restore profiles_guard from migration 0037)
