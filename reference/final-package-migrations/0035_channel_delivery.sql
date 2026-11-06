-- 0035 — outbound WhatsApp / Telegram delivery (spec §23, §46).
-- Every notification — whichever function created it — gets a queued delivery per channel the user BOTH enabled for that event AND has connected.
-- The `deliver-notifications` worker sends them. In-app delivery is the notification row itself.
alter table notification_deliveries add column if not exists next_attempt_at timestamptz not null default now();
create unique index if not exists notification_deliveries_one_per_channel on notification_deliveries(notification_id, channel);
create index if not exists notification_deliveries_due_idx on notification_deliveries(next_attempt_at) where status = 'queued';

create or replace function queue_notification_deliveries() returns trigger language plpgsql security definer set search_path = public as $$
declare v_prefs notification_preferences%rowtype; v_ch channel_type;
begin
  select * into v_prefs from notification_preferences where user_id = new.user_id and event_type = new.event_type;
  if not found then return new; end if;                    -- no preference row = in-app only (defaults live in the repository layer)
  foreach v_ch in array array['whatsapp','telegram']::channel_type[] loop
    if (v_ch = 'whatsapp' and v_prefs.whatsapp) or (v_ch = 'telegram' and v_prefs.telegram) then
      if exists (select 1 from channel_connections c where c.user_id = new.user_id and c.channel = v_ch and c.status = 'connected') then
        insert into notification_deliveries(notification_id, channel, status) values (new.id, v_ch, 'queued') on conflict do nothing;
      end if;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists notifications_queue_deliveries on notifications;
create trigger notifications_queue_deliveries after insert on notifications for each row execute function queue_notification_deliveries();
