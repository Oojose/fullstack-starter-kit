-- 0037: SECURITY — stop users from promoting or verifying themselves, and give operations a way to review accounts.
--
-- The row-level-security update policies on profiles / seller_profiles / agent_profiles let a signed-in user change ANY column of their OWN
-- row. That meant a user could:
--   * set profiles.is_platform_admin = true (become an administrator) or change profiles.role,
--   * set verification_status = 'verified' on their own profile / seller profile / transporter (agent) profile, passing the delivery-dispatch
--     "verified" filter, and
--   * write their own transporter rating / completion counters (rigging dispatch ranking) or seller trust score / on-time rate.
-- Fix: triggers that refuse those changes when the caller is an end user. Service-role code (Edge Functions, migrations) has no end-user uid,
-- so server logic is unaffected; platform administrators may still make these changes (they go through the audited functions below).
-- Note: the internal identifier for the Transporter role remains 'agent' (enum value, table names) so historical records stay valid;
-- people only ever see the word "Transporter".

create or replace function caller_is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from profiles where id = auth.uid()), false)
$$;

create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not caller_is_platform_admin() then
    if new.role is distinct from old.role or new.is_platform_admin is distinct from old.is_platform_admin or new.verification_status is distinct from old.verification_status then
      raise exception 'Only TES operations can change role, admin access or verification.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_trg on profiles;
create trigger profiles_guard_trg before update on profiles for each row execute function profiles_guard();

create or replace function seller_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.on_time_rate := 0; new.trust_score := 0;          -- a new storefront can't start out "verified" or "trusted"
    elsif new.verification_status is distinct from old.verification_status or new.on_time_rate is distinct from old.on_time_rate or new.trust_score is distinct from old.trust_score then
      raise exception 'Only TES operations can change verification or trust scores.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists seller_profiles_guard_trg on seller_profiles;
create trigger seller_profiles_guard_trg before insert or update on seller_profiles for each row execute function seller_profiles_guard();

create or replace function agent_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.total_offered := 0; new.total_accepted := 0; new.total_declined := 0; new.total_expired := 0;
      new.total_completed := 0; new.total_failed := 0; new.rating := 5.0; new.last_failure_at := null;
    elsif new.verification_status is distinct from old.verification_status or new.rating is distinct from old.rating or new.last_failure_at is distinct from old.last_failure_at
       or new.total_offered is distinct from old.total_offered or new.total_accepted is distinct from old.total_accepted or new.total_declined is distinct from old.total_declined
       or new.total_expired is distinct from old.total_expired or new.total_completed is distinct from old.total_completed or new.total_failed is distinct from old.total_failed then
      raise exception 'Only TES operations can change verification, rating or delivery history.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists agent_profiles_guard_trg on agent_profiles;
create trigger agent_profiles_guard_trg before insert or update on agent_profiles for each row execute function agent_profiles_guard();

-- With self-verification closed, TES operations review sellers and Transporters here. Admin-only, needs a note, cannot review yourself, audited.
create or replace function admin_list_accounts_for_review() returns table (user_id uuid, kind text, name text, status verification_status, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select a.user_id, 'agent'::text, a.display_name, a.verification_status, a.created_at from agent_profiles a
    union all
    select s.user_id, 'seller'::text, s.business_name, s.verification_status, s.created_at from seller_profiles s
    order by 5 desc limit 1000;
end $$;

create or replace function admin_review_account(p_user uuid, p_kind text, p_status verification_status, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_before verification_status; v_label text;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the decision is required.'; end if;
  if p_user = auth.uid() then raise exception 'You can''t review your own account.'; end if;
  if p_kind = 'agent' then
    select verification_status into v_before from agent_profiles where user_id = p_user for update;
    update agent_profiles set verification_status = p_status where user_id = p_user;
  elsif p_kind = 'seller' then
    select verification_status into v_before from seller_profiles where user_id = p_user for update;
    update seller_profiles set verification_status = p_status where user_id = p_user;
  else raise exception 'kind must be agent or seller.'; end if;
  if not found then raise exception 'Account not found.'; end if;
  v_label := case p_kind when 'agent' then 'transporter' else 'seller' end;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, before_state, after_state)
    values (auth.uid(), 'ACCOUNT_REVIEWED', p_kind || '_profile', p_user, jsonb_build_object('status', v_before),
            jsonb_build_object('status', p_status, 'note', p_note, 'summary', initcap(v_label) || ' account ' || v_before || ' → ' || p_status || ' — ' || p_note));
  insert into notifications(user_id, event_type, title, body) values (p_user, 'order_status_change', 'Your account was reviewed', 'Status: ' || p_status || '. ' || p_note);
end $$;
revoke all on function admin_list_accounts_for_review() from public, anon;
revoke all on function admin_review_account(uuid, text, verification_status, text) from public, anon;
grant execute on function admin_list_accounts_for_review() to authenticated;
grant execute on function admin_review_account(uuid, text, verification_status, text) to authenticated;
