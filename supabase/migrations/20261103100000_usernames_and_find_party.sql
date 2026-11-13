-- Usernames and "find a person" (exact match only).
--
-- WHY: a deal is proposed to a specific person, found by their phone number or username. TES never shows a browsable list of sellers, buyers, transporters or Sourcers.
--   * Phone sign-up: the verified phone number IS the username (E.164, e.g. +2348031234567). Email sign-up: the person picks a username (3-20 letters, digits, underscore).
--   * There is no public "is this name free?" check (it would let anyone test which names exist). find_party() matches ONE person by exact username / phone, rate-limited, and returns only what is needed to be sure it is the right person.
--   * Usernames can only be set through set_my_username() (validated), never by a direct table update, and phone-style usernames come only from the verified
--     phone on the sign-in account — so nobody can claim someone else's number as their name.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

alter table profiles add column if not exists username text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_username_format') then
    alter table profiles add constraint profiles_username_format check (username is null or username ~ '^(\+[1-9][0-9]{7,14}|[a-z][a-z0-9_]{2,19})$');
  end if;
end $$;
create unique index if not exists profiles_username_key on profiles (username) where username is not null;

-- Names that would let someone pose as TES or its staff.
create or replace function public._username_ok(p text) returns boolean language sql immutable as $$
  select p ~ '^[a-z][a-z0-9_]{2,19}$'
     and p !~ '^(admin|administrator|root|support|help|official|moderator|staff|system|null|undefined)(_|[0-9]*$)'
     and p !~ 'tes_?(team|staff|admin|support|official)';
$$;

-- Sign-up trigger: also records the username (the verified phone, or the one chosen at sign-up when it is valid and free).
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_phone text := case when nullif(new.phone, '') is null then null when new.phone like '+%' then new.phone else '+' || new.phone end;
        v_name text := lower(btrim(coalesce(new.raw_user_meta_data->>'username', '')));
        v_role user_role := coalesce((new.raw_user_meta_data->>'role')::user_role, 'buyer');
        v_display text := coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), new.email, v_phone);
begin
  if v_phone is not null then v_name := v_phone;
  elsif not public._username_ok(v_name) or exists (select 1 from profiles where username = v_name) then v_name := null; end if;
  begin
    insert into profiles (id, role, display_name, email, phone, username) values (new.id, v_role, v_display, new.email, v_phone, v_name);
  exception when unique_violation then
    insert into profiles (id, role, display_name, email, phone, username) values (new.id, v_role, v_display, new.email, v_phone, null);   -- lost a race for the name: sign-up still succeeds
  end;
  return new;
end $$;

-- Existing accounts that already sign in with a phone number get it as their username.
update profiles p set username = '+' || ltrim(u.phone, '+')
from auth.users u
where u.id = p.id and nullif(u.phone, '') is not null and p.username is null
  and not exists (select 1 from profiles x where x.username = '+' || ltrim(u.phone, '+'));

-- profiles_guard (latest definition is in 20261030110000) + one rule: end users cannot write `username` directly.
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated', 'anon') and not caller_is_platform_admin() then
    if new.is_platform_admin is distinct from old.is_platform_admin or new.verification_status is distinct from old.verification_status then
      raise exception 'Only TES operations can change admin access or verification.' using errcode = 'insufficient_privilege';
    end if;
    if new.role is distinct from old.role and not exists (select 1 from profile_roles where user_id = old.id and role = new.role) then
      raise exception 'You can only switch to a role you hold.' using errcode = 'insufficient_privilege';
    end if;
    if new.username is distinct from old.username then
      raise exception 'Change your username from Settings.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

create or replace function public.set_my_username(p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_name text := lower(btrim(coalesce(p_username, ''))); v_current text; v_wait int;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;
  select username into v_current from profiles where id = v_uid;
  if v_current like '+%' then raise exception 'Your phone number is your username.'; end if;
  if not public._username_ok(v_name) then raise exception 'Use 3 to 20 letters, digits or underscores, starting with a letter. Some names are reserved.'; end if;
  v_wait := rate_limit_hit(v_uid, 'set_username', 5, 86400);
  if v_wait > 0 then raise exception 'You have changed your username a lot today. Try again later.'; end if;
  begin
    update profiles set username = v_name where id = v_uid;
  exception when unique_violation then raise exception 'That username is taken. Try another.'; end;
  return v_name;
end $$;

-- Find ONE person by exact username or phone number. Returns nothing for a near-miss, so the directory cannot be walked or scraped.
-- Only the verified-phone / chosen username is matched (never the editable profile phone), so the person returned is who the number really belongs to.
create or replace function public.find_party(p_query text, p_role text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_q text := lower(btrim(coalesce(p_query, ''))); v_phone text := _norm_phone(p_query); v_wait int; r record; v_roles text[];
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;
  if p_role is not null and p_role not in ('buyer', 'seller', 'agent', 'sourcer') then raise exception 'Unknown role.'; end if;
  if length(v_q) < 3 or length(v_q) > 40 then return null; end if;
  v_wait := rate_limit_hit(v_uid, 'find_party', 30, 60);
  if v_wait > 0 then raise exception 'You are searching too fast. Try again in % seconds.', v_wait; end if;
  select p.id, p.display_name, p.username, p.verification_status into r
  from profiles p
  where p.id <> v_uid and p.username in (v_q, coalesce(v_phone, v_q))
    and (p_role is null or exists (select 1 from profile_roles pr where pr.user_id = p.id and pr.role = p_role::user_role))
  limit 1;
  if not found then return null; end if;
  select coalesce(array_agg(pr.role::text order by pr.role::text), '{}') into v_roles from profile_roles pr where pr.user_id = r.id;
  return jsonb_build_object(
    'id', r.id, 'name', r.display_name, 'roles', to_jsonb(v_roles), 'verified', r.verification_status = 'verified',
    'username', case when r.username like '+%' then left(r.username, 4) || '••••' || right(r.username, 3) else r.username end,
    'business', (select business_name from seller_profiles where user_id = r.id)
  );
end $$;

revoke all on function public._username_ok(text), public.set_my_username(text), public.find_party(text, text) from public, anon;
grant execute on function public._username_ok(text) to authenticated, service_role;
grant execute on function public.set_my_username(text), public.find_party(text, text) to authenticated, service_role;

-- Checks (branch):
--   1. Sign up with a phone number: profiles.username = '+234…'. Sign up with email + username 'ada_stores': username = 'ada_stores'. Taken / reserved ('admin') -> username null, sign-up still works.
--   2. As user A: update profiles set username = 'x_name' where id = auth.uid()  -> "Change your username from Settings." ; select set_my_username('x_name') -> works once, then 5/day.
--   3. As user B: select find_party('0803 123 4567') / find_party('ada_stores') -> one row of JSON; find_party('ada') -> null (no partial matches); 31 calls in a minute -> refused.
--   4. As anon: select find_party('ada_stores') -> permission denied. There is deliberately no "is this name free?" call: a name that is taken at sign-up is simply left unset, and the person is asked to choose another in Settings.
-- Rollback: drop function find_party, set_my_username, _username_ok; drop index profiles_username_key; alter table profiles drop column username;
--           restore handle_new_user from 0001 and profiles_guard from 20261030110000.
