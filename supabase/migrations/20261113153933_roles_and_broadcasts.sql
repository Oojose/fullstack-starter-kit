-- Intermediate bootstrap applied before the complete role/broadcast migration below.
-- It seeds each account's current role and creates the role-switch RPCs. The following
-- restore_role_and_broadcast_workflows migration completes the broadcast schema and
-- replaces this distance helper with the correct longitude delta.
create table if not exists profile_roles (
  user_id uuid not null references profiles(id) on delete cascade,
  role user_role not null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
alter table profile_roles enable row level security;
drop policy if exists profile_roles_select_own on profile_roles;
create policy profile_roles_select_own on profile_roles for select using (user_id = auth.uid());
revoke insert, update, delete on profile_roles from authenticated, anon;
insert into profile_roles (user_id, role) select id, role from profiles on conflict do nothing;

create or replace function profiles_hold_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profile_roles (user_id, role) values (new.id, new.role) on conflict do nothing;
  return new;
end $$;
drop trigger if exists profiles_hold_role_trg on profiles;
create trigger profiles_hold_role_trg after insert or update of role on profiles for each row execute function profiles_hold_role();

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

create or replace function my_roles() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(role::text order by role::text), '{}'::text[]) from profile_roles where user_id = auth.uid();
$$;
create or replace function add_my_role(p_role text) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_role user_role; v_name text;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if p_role not in ('buyer', 'seller', 'agent', 'sourcer') then raise exception 'Unknown role.'; end if;
  v_role := p_role::user_role;
  select display_name into v_name from profiles where id = v_uid;
  insert into profile_roles (user_id, role) values (v_uid, v_role) on conflict do nothing;
  if v_role = 'buyer' then insert into buyer_profiles (user_id, buyer_name) values (v_uid, v_name) on conflict do nothing;
  elsif v_role = 'seller' then insert into seller_profiles (user_id, business_name) values (v_uid, v_name) on conflict do nothing;
  elsif v_role = 'agent' then insert into agent_profiles (user_id, display_name) values (v_uid, v_name) on conflict do nothing;
  end if;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'ROLE_ADDED', 'profile', v_uid, jsonb_build_object('role', p_role));
end $$;
create or replace function switch_my_role(p_role text) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if p_role not in ('buyer', 'seller', 'agent', 'sourcer') then raise exception 'Unknown role.'; end if;
  if not exists (select 1 from profile_roles where user_id = v_uid and role = p_role::user_role) then raise exception 'Add this role to your account first.'; end if;
  update profiles set role = p_role::user_role where id = v_uid;
end $$;

create or replace function _km(lat1 double precision, lon1 double precision, lat2 double precision, lon2 double precision) returns double precision language sql immutable as $$
  select 2 * 6371 * asin(least(1, sqrt(power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon2) / 2), 2))));
$$;
