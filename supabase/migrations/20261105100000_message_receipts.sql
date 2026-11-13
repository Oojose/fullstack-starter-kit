-- Message ticks (like WhatsApp): sent, delivered, read.
--   * sent      : the message is saved (a row exists).
--   * delivered : the other person's app has received it (messages.delivered_at) — set when their app next checks in, even if they have not opened the conversation.
--   * read      : the other person has the conversation open (messages.read_at) — set when they view it.
-- Both columns already exist (0005); nothing could set them for in-app messages, so these two functions do. A person can only mark messages addressed to them
-- (in a conversation they belong to, not sent by them), and only ever forward in time: a timestamp is never changed once set.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

create index if not exists messages_undelivered_idx on messages (conversation_id) where delivered_at is null;
-- Realtime: make sure `messages` is published so the sender's ticks turn green live (a no-op if it already is).
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
create index if not exists messages_unread_idx on messages (conversation_id) where read_at is null;

-- "My app has received everything addressed to me." Called when the app is open (and again when new alerts arrive).
create or replace function public.mark_messages_delivered() returns int
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_n int;
begin
  if v_uid is null then return 0; end if;
  update messages m set delivered_at = now()
  from conversation_participants p
  where p.user_id = v_uid and p.left_at is null and p.conversation_id = m.conversation_id
    and m.delivered_at is null and m.direction <> 'system' and m.sender_user_id is distinct from v_uid;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- "I am looking at this conversation." Also counts as delivered.
create or replace function public.mark_conversation_read(p_conversation uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_n int;
begin
  if v_uid is null or not exists (select 1 from conversation_participants where conversation_id = p_conversation and user_id = v_uid and left_at is null) then return 0; end if;
  update messages set read_at = now(), delivered_at = coalesce(delivered_at, now())
  where conversation_id = p_conversation and read_at is null and direction <> 'system' and sender_user_id is distinct from v_uid;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.mark_messages_delivered(), public.mark_conversation_read(uuid) from public, anon;
grant execute on function public.mark_messages_delivered(), public.mark_conversation_read(uuid) to authenticated, service_role;

-- Checks (branch):
--   1. A sends B a message: delivered_at and read_at are null. As B: select mark_messages_delivered() -> 1, delivered_at set, read_at still null.
--   2. As B: select mark_conversation_read('<conversation>') -> read_at set. Calling it again -> 0 (nothing changes).
--   3. As A: neither function touches A's own messages. As C (not in the conversation): mark_conversation_read -> 0.
-- Rollback: drop function mark_messages_delivered(), mark_conversation_read(uuid); drop index messages_undelivered_idx, messages_unread_idx;
