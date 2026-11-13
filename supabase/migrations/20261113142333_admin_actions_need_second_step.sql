create or replace function public.session_has_second_step() returns boolean language sql stable set search_path=public,pg_temp as $$ select coalesce(auth.jwt()->>'aal','')='aal2' $$;
create or replace function public.admin_session_ok() returns boolean language sql stable set search_path=public,pg_temp as $$ select coalesce(nullif(current_setting('app.admin_mfa',true),''),'on')='off' or public.session_has_second_step() $$;
create or replace function public.caller_is_platform_admin_identity() returns boolean language sql stable security invoker set search_path=public,pg_temp as $$ select exists(select 1 from public.user_roles where user_id=auth.uid() and role='platform_admin') $$;
create or replace function public.caller_is_platform_admin() returns boolean language sql stable security invoker set search_path=public,pg_temp as $$ select public.caller_is_platform_admin_identity() and public.admin_session_ok() $$;
create or replace function public.assert_platform_admin() returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and is_platform_admin) then raise exception 'Platform admin only.' using errcode='insufficient_privilege'; end if;
 if not public.admin_session_ok() then raise exception 'Enter your two-step sign-in code to continue.' using errcode='insufficient_privilege',hint='mfa_verify_required'; end if;
end $$;
create or replace function public.staff_has_role(p_role text) returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select public.admin_session_ok() and coalesce((select active and p_role=any(roles) from public.staff_members where user_id=auth.uid()),false) $$;
create or replace function public.staff_has_any_role(p_roles text[]) returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select public.admin_session_ok() and coalesce((select active and roles&&p_roles from public.staff_members where user_id=auth.uid()),false) $$;
create or replace function public.verify_audit_chain() returns table(broken_seq bigint,reason text) language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.audit_log; v_prev text:=null; v_expect bigint:=0;
begin
 if auth.role()<>'service_role' and not(exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin) and public.admin_session_ok()) then raise exception 'Only platform admins can verify the audit trail.' using errcode='insufficient_privilege'; end if;
 for r in select * from public.audit_log order by seq loop
  v_expect:=v_expect+1;
  if r.seq<>v_expect then broken_seq:=r.seq; reason:='a row is missing or out of order before this one'; return next; return; end if;
  if r.prev_hash is distinct from v_prev then broken_seq:=r.seq; reason:='link to the previous row does not match'; return next; return; end if;
  if r.row_hash is distinct from public.audit_log_row_hash(r) then broken_seq:=r.seq; reason:='this row was changed after it was written'; return next; return; end if;
  v_prev:=r.row_hash;
 end loop;
end $$;
drop policy if exists fee_rules_admin_write on public.fee_rules;
create policy fee_rules_admin_write on public.fee_rules for all using(public.caller_is_platform_admin() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin)) with check(public.caller_is_platform_admin() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
drop policy if exists commission_configs_admin_write on public.platform_commission_configs;
create policy commission_configs_admin_write on public.platform_commission_configs for all using(public.caller_is_platform_admin() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin)) with check(public.caller_is_platform_admin() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
drop policy if exists dispatch_weights_admin_write on public.dispatch_weight_configs;
create policy dispatch_weights_admin_write on public.dispatch_weight_configs for all using(public.caller_is_platform_admin() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin)) with check(public.caller_is_platform_admin() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
drop policy if exists audit_admin_read on public.audit_log;
create policy audit_admin_read on public.audit_log for select using(public.admin_session_ok() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
drop policy if exists category_versions_admin_read on public.category_schema_versions;
create policy category_versions_admin_read on public.category_schema_versions for select using(public.admin_session_ok() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
drop policy if exists security_events_admin_read on public.security_events;
create policy security_events_admin_read on public.security_events for select using(public.admin_session_ok() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
drop policy if exists dispute_entries_read on public.dispute_entries;
create policy dispute_entries_read on public.dispute_entries for select using(
 exists(select 1 from public.orders o where o.id=order_id and auth.uid() in(o.buyer_id,o.seller_id,o.agent_id))
 or exists(select 1 from public.sourcing_requests r where r.id=sourcing_request_id and auth.uid() in(r.client_id,r.sourcer_id))
 or(public.admin_session_ok() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin))
);
drop policy if exists delivery_evidence_admin_read on storage.objects;
create policy delivery_evidence_admin_read on storage.objects for select using(bucket_id='delivery-evidence' and public.admin_session_ok() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
drop policy if exists sourcing_evidence_admin_read on storage.objects;
create policy sourcing_evidence_admin_read on storage.objects for select using(bucket_id='sourcing-evidence' and public.admin_session_ok() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin));
revoke all on function public.session_has_second_step(),public.admin_session_ok(),public.caller_is_platform_admin_identity() from public;
grant execute on function public.session_has_second_step(),public.admin_session_ok(),public.caller_is_platform_admin_identity() to anon,authenticated,service_role;