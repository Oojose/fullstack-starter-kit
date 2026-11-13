-- Fixes found while re-reviewing item 2 (roles + broadcasts). Safe to run whether or not 20261030110000 was already applied. Idempotent.
-- NOT RUN against a live database when written (no Postgres available to the author): use a Supabase branch.

-- 1. profiles_guard: the first draft of 20261030110000 dropped the `current_user in ('authenticated','anon')` test that migration 0050 added. Without it, verification
--    decisions made by server functions (not by an administrator) would have been refused. Restored; the "only a role you hold" rule is kept.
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

-- 2. Channel delivery defaults. Until now a notification type with no saved preference row was delivered IN-APP ONLY, while the Notifications screen showed
--    WhatsApp/Telegram as on by default for some types. For broadcast requests ("first to accept wins") an in-app-only alert is too slow, so the database now uses the
--    SAME defaults the screen shows (see DEFAULT_PREFS in src/lib/notification-prefs.ts). A person who saved their own preferences is unaffected; people who have connected
--    WhatsApp/Telegram and never changed anything will start receiving these types there. They can turn any of them off in Settings -> Notifications.
create or replace function _default_channels(p_event text) returns text[] language sql immutable as $$
  select case p_event
    when 'new_lead' then array['whatsapp']
    when 'payment_settled' then array['whatsapp']
    when 'delivery_exception' then array['whatsapp', 'telegram']
    when 'dispute_opened' then array['whatsapp']
    when 'broadcast_new' then array['whatsapp', 'telegram']
    else array[]::text[] end;
$$;

create or replace function queue_notification_deliveries() returns trigger language plpgsql security definer set search_path = public as $$
declare v_prefs notification_preferences%rowtype; v_ch channel_type; v_wa boolean; v_tg boolean;
begin
  select * into v_prefs from notification_preferences where user_id = new.user_id and event_type = new.event_type;
  if found then v_wa := v_prefs.whatsapp; v_tg := v_prefs.telegram;
  else v_wa := 'whatsapp' = any (_default_channels(new.event_type)); v_tg := 'telegram' = any (_default_channels(new.event_type));
  end if;
  foreach v_ch in array array['whatsapp', 'telegram']::channel_type[] loop
    if (v_ch = 'whatsapp' and v_wa) or (v_ch = 'telegram' and v_tg) then
      if exists (select 1 from channel_connections c where c.user_id = new.user_id and c.channel = v_ch and c.status = 'connected') then
        insert into notification_deliveries (notification_id, channel, status) values (new.id, v_ch, 'queued') on conflict do nothing;
      end if;
    end if;
  end loop;
  return new;
end $$;

-- Checks: (a) as a verification reviewer (non-admin) the verification decision functions still succeed;
--         (b) insert a 'broadcast_new' notification for a user with a connected WhatsApp channel and no preference row -> a queued notification_deliveries row appears;
--         (c) update profiles set role = 'agent' where id = auth.uid() as a user who doesn't hold agent -> refused.
