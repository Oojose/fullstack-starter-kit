-- Security & privacy hardening. Additive/idempotent; designed to PRESERVE every access that signed-in users and the service role have today.
-- Apply on a Supabase branch or staging project first, then run the checks at the bottom. Rollback notes are at the end.

-- 1. The unauthenticated `anon` role (anyone holding the public anon key) can no longer execute SECURITY DEFINER functions.
--    Postgres grants EXECUTE to PUBLIC by default, so ~100 user/staff RPCs were callable without signing in (most then fail on auth.uid(), but that
--    should be a second layer, not the only one). For each function we remember who can execute it NOW, revoke from PUBLIC and anon, and re-grant
--    exactly to authenticated / service_role if they had it — so the money functions that were deliberately revoked from `authenticated` stay revoked.
--    Trigger functions and two public-by-design lookups are left alone.
do $$
declare r record; auth_ok boolean; svc_ok boolean; n int := 0;
begin
  for r in
    select p.oid, p.oid::regprocedure as sig
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
      and p.proname not in ('phone_is_valid', 'country_payment_methods_available')
  loop
    auth_ok := has_function_privilege('authenticated', r.oid, 'execute');
    svc_ok  := has_function_privilege('service_role', r.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', r.sig);
    if auth_ok then execute format('grant execute on function %s to authenticated', r.sig); end if;
    if svc_ok  then execute format('grant execute on function %s to service_role', r.sig); end if;
    n := n + 1;
  end loop;
  raise notice 'anon/PUBLIC execute revoked on % SECURITY DEFINER functions', n;
end $$;

-- Future functions in public are not callable by anon unless someone grants it on purpose.
do $$ begin
  alter default privileges for role postgres in schema public revoke execute on functions from anon, public;
exception when others then raise notice 'could not alter default function privileges: %', sqlerrm; end $$;

-- 2. `anon` reads reference data only. Row-level security already denied everything else; this removes the grant as well.
do $$ begin
  revoke all on all tables in schema public from anon;
  revoke all on all sequences in schema public from anon;
  grant select on public.countries, public.currencies, public.adjudication_terms to anon;
  alter default privileges for role postgres in schema public revoke all on tables from anon;
exception when others then raise notice 'anon table revoke skipped: %', sqlerrm; end $$;

-- 3. Counterparties must not be able to read each other's contact details. profiles_select_counterparty lets the other side of an order see a profile ROW
--    (to show a name), which until now included email and phone — through the API, not just the UI. Platform rule: contact happens inside TES only.
--    Column privileges remove email/phone for everyone; a person reads their OWN via my_contact(). Staff use the admin_* RPCs (SECURITY DEFINER).
revoke select on public.profiles from authenticated;
grant select (id, role, display_name, country, avatar_url, verification_status, is_platform_admin, created_at, updated_at) on public.profiles to authenticated;

create or replace function public.my_contact() returns table (email text, phone text)
language sql stable security definer set search_path = public as $$
  select p.email, p.phone from public.profiles p where p.id = auth.uid()
$$;
revoke all on function public.my_contact() from public, anon;
grant execute on function public.my_contact() to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------------------------------
-- Checks to run after applying (all should hold):
--   select count(*) from information_schema.routine_privileges where grantee in ('anon','PUBLIC') and specific_schema = 'public'
--     and routine_name in ('ledger_post_batch','deposit_record','wallet_summary','admin_list_users','dispute_open');            -- expect 0
--   -- as a signed-in user:  select email from profiles where id <> auth.uid();   -- expect: permission denied for column email
--   -- as a signed-in user:  select * from my_contact();                           -- expect: your own email and phone
-- Rollback (only if something unexpected breaks; each line restores the previous behaviour):
--   grant select on public.profiles to authenticated;
--   grant execute on all functions in schema public to anon;
--   grant select on all tables in schema public to anon;
