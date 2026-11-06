-- Back-office actions that go straight to the database now need a session that has passed two-step sign-in (aal2),
-- the same rule the dispute and withdrawal functions already apply. Every admin and staff gate funnels through the
-- functions below, so a signed-in administrator on a password-only session can no longer change fees, read the audit
-- trail, grant roles, or run any admin RPC by calling the database directly.
--
-- Operator switch (the same idea as MFA_ADMIN_POLICY=off for the functions): an owner can run
--   alter database postgres set app.admin_mfa = 'off';      -- emergency only; back to on:  alter database postgres reset app.admin_mfa;
-- Service-role calls (Edge Functions) carry no user session and are unaffected; they check the code themselves (requireMfa).

create or replace function session_has_second_step() returns boolean language sql stable set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

-- True when the second step is not required (operator switch off) or this session has passed it.
create or replace function admin_session_ok() returns boolean language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('app.admin_mfa', true), ''), 'on') = 'off' or session_has_second_step()
$$;

-- "Is this account an administrator?" with no session requirement: the app uses it to decide whether to show the code screen.
create or replace function caller_is_platform_admin_identity() returns boolean language sql stable security invoker set search_path = public as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role = 'platform_admin')
$$;

-- Every existing caller (about twenty policies and functions) now means "administrator on a session that passed the second step".
create or replace function caller_is_platform_admin() returns boolean language sql stable security invoker set search_path = public as $$
  select caller_is_platform_admin_identity() and admin_session_ok()
$$;

create or replace function assert_platform_admin() returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_platform_admin) then
    raise exception 'Platform admin only.' using errcode = 'insufficient_privilege';
  end if;
  if not admin_session_ok() then
    raise exception 'Enter your two-step sign-in code to continue.' using errcode = 'insufficient_privilege', hint = 'mfa_verify_required';
  end if;
end $$;

create or replace function staff_has_role(p_role text) returns boolean language sql stable security definer set search_path = public as $$
  select admin_session_ok() and coalesce((select active and p_role = any(roles) from staff_members where user_id = auth.uid()), false)
$$;
create or replace function staff_has_any_role(p_roles text[]) returns boolean language sql stable security definer set search_path = public as $$
  select admin_session_ok() and coalesce((select active and roles && p_roles from staff_members where user_id = auth.uid()), false)
$$;

create or replace function verify_audit_chain() returns table (broken_seq bigint, reason text)
language plpgsql stable security definer set search_path = public as $$
declare r audit_log; v_prev text := null; v_expect bigint := 0;
begin
  if auth.role() <> 'service_role' and not (exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin) and admin_session_ok()) then
    raise exception 'Only platform admins can verify the audit trail.' using errcode = 'insufficient_privilege';
  end if;
  for r in select * from audit_log order by seq loop
    v_expect := v_expect + 1;
    if r.seq <> v_expect then broken_seq := r.seq; reason := 'a row is missing or out of order before this one'; return next; return; end if;
    if r.prev_hash is distinct from v_prev then broken_seq := r.seq; reason := 'link to the previous row does not match'; return next; return; end if;
    if r.row_hash is distinct from audit_log_row_hash(r) then broken_seq := r.seq; reason := 'this row was changed after it was written'; return next; return; end if;
    v_prev := r.row_hash;
  end loop;
end $$;

-- Policies that checked the profile flag directly, now through the same session rule.
drop policy if exists fee_rules_admin_write on fee_rules;
create policy fee_rules_admin_write on fee_rules for all
  using (caller_is_platform_admin() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin))
  with check (caller_is_platform_admin() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop policy if exists commission_configs_admin_write on platform_commission_configs;
create policy commission_configs_admin_write on platform_commission_configs for all
  using (caller_is_platform_admin() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin))
  with check (caller_is_platform_admin() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop policy if exists dispatch_weights_admin_write on dispatch_weight_configs;
create policy dispatch_weights_admin_write on dispatch_weight_configs for all
  using (caller_is_platform_admin() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin))
  with check (caller_is_platform_admin() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop policy if exists audit_admin_read on audit_log;
create policy audit_admin_read on audit_log for select
  using (admin_session_ok() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop policy if exists category_versions_admin_read on category_schema_versions;
create policy category_versions_admin_read on category_schema_versions for select
  using (admin_session_ok() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop policy if exists security_events_admin_read on security_events;
create policy security_events_admin_read on security_events for select
  using (admin_session_ok() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop policy if exists dispute_entries_read on dispute_entries;
create policy dispute_entries_read on dispute_entries for select using (
  exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id))
  or exists (select 1 from sourcing_requests r where r.id = sourcing_request_id and auth.uid() in (r.client_id, r.sourcer_id))
  or (admin_session_ok() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin)));

drop policy if exists delivery_evidence_admin_read on storage.objects;
create policy delivery_evidence_admin_read on storage.objects for select using (
  bucket_id = 'delivery-evidence' and admin_session_ok() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop policy if exists sourcing_evidence_admin_read on storage.objects;
create policy sourcing_evidence_admin_read on storage.objects for select using (
  bucket_id = 'sourcing-evidence' and admin_session_ok() and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

-- Privileges: new functions are closed to signed-out visitors by default. Policies that run for anon still evaluate the helpers, and the "am I an admin" probe works signed out.
revoke all on function session_has_second_step(), admin_session_ok(), caller_is_platform_admin_identity() from public;
grant execute on function session_has_second_step(), admin_session_ok(), caller_is_platform_admin_identity() to anon, authenticated, service_role;

-- Checks (branch):
--   1. Sign in as an administrator with the password only (aal1): select caller_is_platform_admin();  -> false.  select caller_is_platform_admin_identity(); -> true.
--      select * from audit_log limit 1;  -> no rows.   update fee_rules set base_fee = base_fee;  -> 0 rows / denied.   select admin_list_users(...);  -> "Enter your two-step sign-in code".
--   2. Pass the code (aal2) and repeat: each works as before. A normal user is unaffected everywhere.
--   3. Edge Functions (service role) still work.
-- Rollback: re-run the previous definitions (0044 staff_has_role/staff_has_any_role, 20261028082437 caller_is_platform_admin, 0020 assert_platform_admin, 20261105110000 verify_audit_chain, and the policies named above); drop the three new functions last.
