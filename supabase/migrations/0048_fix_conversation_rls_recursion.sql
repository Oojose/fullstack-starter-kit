-- 0048: the original conversation policies referred to conversation_participants from inside a policy ON conversation_participants,
-- which PostgreSQL rejects ("infinite recursion detected in policy"). Any signed-in read of chats or messages failed.
-- Membership is now answered by a security-definer helper, which reads the table without re-entering the policy.
create or replace function is_conversation_member(p_conversation uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_participants where conversation_id = p_conversation and user_id = auth.uid())
$$;
revoke all on function is_conversation_member(uuid) from public, anon;
grant execute on function is_conversation_member(uuid) to authenticated;

drop policy if exists conversations_select_member on conversations;
create policy conversations_select_member on conversations for select using (is_conversation_member(id));
drop policy if exists conv_participants_select_own on conversation_participants;
create policy conv_participants_select_own on conversation_participants for select using (user_id = auth.uid() or is_conversation_member(conversation_id));
drop policy if exists messages_select_member on messages;
create policy messages_select_member on messages for select using (is_conversation_member(conversation_id));
drop policy if exists messages_insert_own_in_app on messages;
create policy messages_insert_own_in_app on messages for insert with check (
  sender_user_id = auth.uid() and channel = 'in_app' and direction = 'outbound' and is_conversation_member(conversation_id)
);
