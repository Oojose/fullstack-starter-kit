-- 0039: let platform admins READ the audit log through functions (regular users must never see it; the table keeps its admin-only policy).
-- Security-definer functions that check is_platform_admin themselves, with keyset pagination so a huge table can't be dumped in one call.
create or replace function admin_list_audit(p_limit int default 50, p_before timestamptz default null, p_action text default null, p_entity text default null)
returns table (id uuid, created_at timestamptz, actor_user_id uuid, actor_name text, action text, entity_type text, entity_id uuid, before_state jsonb, after_state jsonb)
language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select a.id, a.created_at, a.actor_user_id, p.display_name, a.action, a.entity_type, a.entity_id, a.before_state, a.after_state
    from audit_log a left join profiles p on p.id = a.actor_user_id
    where (p_before is null or a.created_at < p_before)
      and (p_action is null or a.action = p_action)
      and (p_entity is null or a.entity_type = p_entity or a.entity_id::text = p_entity)
    order by a.created_at desc
    limit greatest(1, least(coalesce(p_limit, 50), 200));
end $$;

create or replace function admin_audit_actions() returns table (action text, n bigint) language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query select a.action, count(*) from audit_log a group by a.action order by count(*) desc limit 200;
end $$;

revoke all on function admin_list_audit(int, timestamptz, text, text) from public, anon;
revoke all on function admin_audit_actions() from public, anon;
grant execute on function admin_list_audit(int, timestamptz, text, text) to authenticated;
grant execute on function admin_audit_actions() to authenticated;
-- Reading the audit log is itself a sensitive act: leave a trace.
create or replace function admin_audit_note_view() returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  -- At most one entry a minute per admin, so refreshing the page doesn't bury the log in its own views.
  if not exists (select 1 from audit_log where actor_user_id = auth.uid() and action = 'AUDIT_LOG_VIEWED' and created_at > now() - interval '1 minute') then
    insert into audit_log(actor_user_id, action, entity_type, metadata) values (auth.uid(), 'AUDIT_LOG_VIEWED', 'audit_log', '{}');
  end if;
end $$;
revoke all on function admin_audit_note_view() from public, anon; grant execute on function admin_audit_note_view() to authenticated;
