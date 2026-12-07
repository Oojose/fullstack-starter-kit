-- Email-only registration with optional phone-shaped usernames, plus live inbox updates.
-- Existing phone-authenticated accounts remain intact; only new phone-only sign-ups are refused.

create or replace function public._username_ok(p text)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select p ~ '^\+[1-9][0-9]{7,14}$'
      or (
        p ~ '^[a-z][a-z0-9_]{2,19}$'
        and p !~ '^(admin|administrator|root|support|help|official|moderator|staff|system|null|undefined)(_|[0-9]*$)'
        and p !~ 'tes_?(team|staff|admin|support|official)'
      );
$function$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_phone text := case
    when nullif(new.phone, '') is null then null
    when new.phone like '+%' then new.phone
    else '+' || new.phone
  end;
  v_name text := lower(btrim(coalesce(new.raw_user_meta_data->>'username', '')));
  v_role user_role := coalesce((new.raw_user_meta_data->>'role')::user_role, 'buyer');
  v_display text := coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), new.email);
begin
  if nullif(btrim(new.email), '') is null then
    raise exception 'Email registration is required. Phone-number registration is not available yet.'
      using errcode = 'check_violation';
  end if;

  if v_phone is not null then
    v_name := v_phone;
  end if;

  if not public._username_ok(v_name) then
    raise exception 'Choose a valid username: 3–20 letters, digits or underscores, or a valid international phone number.'
      using errcode = 'check_violation';
  end if;

  if exists (select 1 from public.profiles where username = v_name) then
    raise exception 'That username is already taken. Choose another.'
      using errcode = 'unique_violation';
  end if;

  insert into public.profiles (id, role, display_name, email, phone, username)
  values (new.id, v_role, v_display, new.email, v_phone, v_name);

  return new;
end
$function$;

create or replace function public.set_my_username(p_username text)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_name text := lower(btrim(coalesce(p_username, '')));
  v_current text;
  v_verified_phone text;
  v_wait int;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;

  select p.username,
         case when nullif(u.phone, '') is null then null
              when u.phone like '+%' then u.phone
              else '+' || u.phone end
    into v_current, v_verified_phone
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = v_uid;

  if v_verified_phone is not null and v_current = v_verified_phone then
    raise exception 'Your verified phone number is your username.';
  end if;

  if not public._username_ok(v_name) then
    raise exception 'Use 3 to 20 letters, digits or underscores, or a valid international phone number. Some names are reserved.';
  end if;

  v_wait := public.rate_limit_hit(v_uid, 'set_username', 5, 86400);
  if v_wait > 0 then raise exception 'You have changed your username a lot today. Try again later.'; end if;

  begin
    update public.profiles set username = v_name where id = v_uid;
  exception when unique_violation then
    raise exception 'That username is taken. Try another.';
  end;

  return v_name;
end
$function$;

-- The app's Inbox subscribes to these two tables. Messages were already published;
-- conversations is touched by the message-insert trigger and notifications carry incoming-call alerts.
do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
    ) then
      alter publication supabase_realtime add table public.conversations;
    end if;
  end if;
end
$publication$;

      or (
        p ~ '^[a-z][a-z0-9_]{2,19}$'
        and p !~ '^(admin|administrator|root|support|help|official|moderator|staff|system|null|undefined)(_|[0-9]*$)'
        and p !~ 'tes_?(team|staff|admin|support|official)'
      );
$function$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_phone text := case
    when nullif(new.phone, '') is null then null
    when new.phone like '+%' then new.phone
    else '+' || new.phone
  end;
  v_name text := lower(btrim(coalesce(new.raw_user_meta_data->>'username', '')));
  v_role user_role := coalesce((new.raw_user_meta_data->>'role')::user_role, 'buyer');
  v_display text := coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), new.email);
begin
  if nullif(btrim(new.email), '') is null then
    raise exception 'Email registration is required. Phone-number registration is not available yet.'
      using errcode = 'check_violation';
  end if;

  if v_phone is not null then
    v_name := v_phone;
  end if;

  if not public._username_ok(v_name) then
    raise exception 'Choose a valid username: 3–20 letters, digits or underscores, or a valid international phone number.'
      using errcode = 'check_violation';
  end if;

  if exists (select 1 from public.profiles where username = v_name) then
    raise exception 'That username is already taken. Choose another.'
      using errcode = 'unique_violation';
  end if;

  insert into public.profiles (id, role, display_name, email, phone, username)
  values (new.id, v_role, v_display, new.email, v_phone, v_name);

  return new;
end
$function$;

create or replace function public.set_my_username(p_username text)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_name text := lower(btrim(coalesce(p_username, '')));
  v_current text;
  v_verified_phone text;
  v_wait int;
begin
  if v_uid is null then raise exception 'AUTH: sign in first.'; end if;

  select p.username,
         case when nullif(u.phone, '') is null then null
              when u.phone like '+%' then u.phone
              else '+' || u.phone end
    into v_current, v_verified_phone
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = v_uid;

  if v_verified_phone is not null and v_current = v_verified_phone then
    raise exception 'Your verified phone number is your username.';
  end if;

  if not public._username_ok(v_name) then
    raise exception 'Use 3 to 20 letters, digits or underscores, or a valid international phone number. Some names are reserved.';
  end if;

  v_wait := public.rate_limit_hit(v_uid, 'set_username', 5, 86400);
  if v_wait > 0 then raise exception 'You have changed your username a lot today. Try again later.'; end if;

  begin
    update public.profiles set username = v_name where id = v_uid;
  exception when unique_violation then
    raise exception 'That username is taken. Try another.';
  end;

  return v_name;
end
$function$;

-- The app's Inbox subscribes to these two tables. Messages were already published;
-- conversations is touched by the message-insert trigger and notifications carry incoming-call alerts.
do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
    ) then
      alter publication supabase_realtime add table public.conversations;
    end if;
  end if;
end
$publication$;
