-- Web push, SMS and email as notification channels, alongside WhatsApp / Telegram.
--
--   * push  : one subscription per browser/device the person turned notifications on for (push_subscriptions). A delivery is one row per notification; the worker sends to every device.
--             Defaults ON for every alert type but only reaches someone who has switched notifications on in this browser (no subscription = nothing queued).
--   * sms   : OFF by default (it costs money). Sent only to the phone number verified at sign-in (auth.users.phone), never to the editable profile phone.
--   * email : OFF by default. Sent to the account's sign-in email.
--   The same trigger queues all of them (one rule for every function that creates a notification); the `deliver-notifications` worker sends them.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

alter table notification_preferences add column if not exists push boolean not null default false;   -- rows saved before this existed: opt in from Settings
alter table notification_preferences add column if not exists sms boolean not null default false;

create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) between 20 and 200),
  auth text not null check (length(auth) between 8 and 100),
  user_agent text check (length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count int not null default 0
);
GRANT SELECT ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

create index if not exists push_subscriptions_user_idx on push_subscriptions (user_id);
alter table push_subscriptions enable row level security;
drop policy if exists push_subscriptions_select_own on push_subscriptions;
create policy push_subscriptions_select_own on push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
revoke all on push_subscriptions from anon;
revoke insert, update, delete on push_subscriptions from authenticated;   -- written only through the two functions below and by the worker

-- Register this browser. The endpoint is unique: on a shared device the new signed-in person takes it over, so the previous person stops getting alerts there.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_wait int;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;
  v_wait := rate_limit_hit(v_uid, 'save_push', 20, 3600);
  if v_wait > 0 then raise exception 'Too many changes. Try again later.'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, failure_count = 0;
  -- at most 10 devices per person: keep the newest
  delete from push_subscriptions where id in (select id from push_subscriptions where user_id = v_uid order by created_at desc offset 10);
end $$;

create or replace function public.remove_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) to authenticated, service_role;

-- Defaults when a person has saved no preference for an event (must match DEFAULT_PREFS in src/lib/notification-prefs.ts).
create or replace function _default_channels(p_event text) returns text[] language sql immutable as $$
  select case p_event
    when 'new_lead' then array['whatsapp', 'push']
    when 'order_status_change' then array['push']
    when 'payment_settled' then array['whatsapp', 'push']
    when 'delivery_exception' then array['whatsapp', 'telegram', 'push']
    when 'dispute_opened' then array['whatsapp', 'push']
    when 'message_from_counterparty' then array['push']
    when 'broadcast_new' then array['whatsapp', 'telegram', 'push']
    else array[]::text[] end;
$$;

create or replace function queue_notification_deliveries() returns trigger language plpgsql security definer set search_path = public as $$
declare v_prefs notification_preferences%rowtype; v_ch channel_type; v_want text[];
begin
  select * into v_prefs from notification_preferences where user_id = new.user_id and event_type = new.event_type;
  if found then
    v_want := array_remove(array[
      case when v_prefs.whatsapp then 'whatsapp' end, case when v_prefs.telegram then 'telegram' end, case when v_prefs.push then 'push' end,
      case when v_prefs.sms then 'sms' end, case when v_prefs.email then 'email' end], null);
  else v_want := _default_channels(new.event_type);
  end if;
  foreach v_ch in array array['whatsapp', 'telegram', 'push', 'sms', 'email']::channel_type[] loop
    continue when not (v_ch::text = any (v_want));
    if v_ch in ('whatsapp', 'telegram') then
      continue when not exists (select 1 from channel_connections c where c.user_id = new.user_id and c.channel = v_ch and c.status = 'connected');
    elsif v_ch = 'push' then
      continue when not exists (select 1 from push_subscriptions s where s.user_id = new.user_id);
    elsif v_ch = 'sms' then
      continue when not exists (select 1 from auth.users u where u.id = new.user_id and u.phone_confirmed_at is not null);
    else
      continue when not exists (select 1 from auth.users u where u.id = new.user_id and u.email_confirmed_at is not null);
    end if;
    insert into notification_deliveries (notification_id, channel, status) values (new.id, v_ch, 'queued') on conflict do nothing;
  end loop;
  return new;
end $$;

-- Checks (branch):
--   1. As a user with a push subscription and no saved preferences: insert a notification of type 'order_status_change' -> one queued 'push' delivery. Without a subscription -> none.
--   2. As a phone sign-up user with sms enabled for an event -> a queued 'sms' delivery; an email-only user with sms enabled -> none. Same for email.
--   3. select * from push_subscriptions as another user -> no rows; insert directly -> permission denied.
--   4. Sign in as B in a browser previously used by A: save_push_subscription with the same endpoint -> the row now belongs to B.
-- Rollback: restore queue_notification_deliveries and _default_channels from 20261030130000; drop function save_push_subscription, remove_push_subscription; drop table push_subscriptions;
--           alter table notification_preferences drop column push, drop column sms. (Enum values cannot be removed; they are harmless.)
