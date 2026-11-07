-- Audit fix (performance): the seller/Sourcer feed is polled every few seconds by everyone who has the screen open, and my_broadcast_feed() / my_broadcasts() were calling
-- _sweep_broadcasts() — an UPDATE — on every read. That turns each poll into a write (row locks, WAL, index churn) for no benefit. Reads are now pure: an open request past its
-- deadline is REPORTED as expired without being rewritten, and the real sweep runs once a minute from pg_cron (create/claim still sweep, which is rare and needs it).
-- Same columns as before, so no app change. Idempotent. NOT RUN against a live database when written: use a branch.

create or replace function my_broadcast_feed() returns table (
  broadcast_id uuid, role text, item_summary text, category text, quantity numeric, unit text, max_unit_price numeric, currency text, city text, state text, details text,
  expires_at timestamptz, created_at timestamptz, outcome text, status text, claimed_unit_price numeric, order_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_role text;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select p.role::text into v_role from profiles p where p.id = v_uid;
  return query
    select b.id, r.role, b.item_summary, b.category, b.quantity, b.unit, b.max_unit_price, b.currency, b.city, b.state, b.details, b.expires_at, b.created_at,
           case when r.outcome = 'notified' and (b.status <> 'open' or b.expires_at <= now()) then 'lost' else r.outcome end,
           case when b.status = 'open' and b.expires_at <= now() then 'expired' else b.status end,
           case when b.claimed_by = v_uid then b.claimed_unit_price else null end,
           case when b.claimed_by = v_uid then b.order_id else null end
    from broadcast_recipients r join order_broadcasts b on b.id = r.broadcast_id
    where r.user_id = v_uid and r.role = v_role
      and ((b.status = 'open' and b.expires_at > now()) or b.created_at > now() - interval '7 days')
    order by (b.status = 'open' and b.expires_at > now()) desc, b.created_at desc
    limit 100;
end $$;

create or replace function my_broadcasts() returns table (
  id uuid, item_summary text, category text, quantity numeric, unit text, max_unit_price numeric, currency text, city text, status text, expires_at timestamptz, created_at timestamptz,
  recipients int, claimed_role text, claimed_by uuid, claimed_name text, claimed_unit_price numeric, order_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  return query
    select b.id, b.item_summary, b.category, b.quantity, b.unit, b.max_unit_price, b.currency, b.city,
           case when b.status = 'open' and b.expires_at <= now() then 'expired' else b.status end,
           b.expires_at, b.created_at,
           (select count(*)::int from broadcast_recipients r where r.broadcast_id = b.id), b.claimed_role, b.claimed_by,
           coalesce((select sp.business_name from seller_profiles sp where sp.user_id = b.claimed_by and b.claimed_role = 'seller'),
                    (select c.display_name from sourcer_profiles c where c.user_id = b.claimed_by and b.claimed_role = 'sourcer')),
           b.claimed_unit_price, b.order_id
    from order_broadcasts b where b.buyer_id = v_uid order by b.created_at desc limit 50;
end $$;

-- Reads don't change anything, so they need no function-level privileges beyond signed-in users (the previous privilege migration already closed anon).
revoke all on function my_broadcast_feed() from public, anon;
revoke all on function my_broadcasts() from public, anon;
grant execute on function my_broadcast_feed() to authenticated, service_role;
grant execute on function my_broadcasts() to authenticated, service_role;

-- Sweep once a minute (needs the pg_cron extension: Supabase dashboard -> Database -> Extensions). If it isn't enabled this does nothing and says so; schedule
-- `select public._sweep_broadcasts();` yourself another way (the claim and create functions still sweep, so correctness never depends on it — only how soon a buyer hears "no one took it").
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sweep-broadcasts', '* * * * *', 'select public._sweep_broadcasts()');
  else
    raise notice 'pg_cron is not enabled: schedule public._sweep_broadcasts() to run every minute.';
  end if;
end $$;
