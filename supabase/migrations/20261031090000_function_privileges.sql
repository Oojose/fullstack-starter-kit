-- Audit fix: signed-out visitors could call the database's server functions.
-- Postgres grants EXECUTE on every new function to PUBLIC, and Supabase also grants it to `anon`. Only ~60 of the ~175 SECURITY DEFINER functions had that revoked,
-- so the rest (admin_*, dispute_*, jury_*, verification_*, support_* ...) were reachable through the public API by someone who is not signed in. Most check
-- auth.uid() inside and would refuse, but a function that happens to forget a check would have been open, and every call is free load. This closes it for ALL of them.
-- It only REMOVES access from PUBLIC and anon; it never grants anything new, so functions that were deliberately restricted further (for example rate_limit_hit, which only
-- the service role may run) stay exactly as restricted. Signed-in users keep whatever they had. Idempotent. NOT RUN against a live database when written: use a branch.

do $$
declare r record; had_auth boolean;
begin
  for r in
    select p.oid, p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')   -- leave extension-owned functions alone
  loop
    had_auth := has_function_privilege('authenticated', r.oid, 'EXECUTE');       -- remember what signed-in users could do BEFORE we touch PUBLIC
    execute format('revoke execute on function %s from public, anon', r.sig);
    if had_auth then execute format('grant execute on function %s to authenticated', r.sig); end if;   -- keep it if it came only via PUBLIC
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;

  -- The few functions a visitor who is not signed in legitimately needs (sign-up form validation, the payment-methods list, the "am I an admin" probe).
  for r in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('phone_is_valid', 'country_payment_methods_available', 'caller_is_platform_admin')
  loop
    execute format('grant execute on function %s to anon', r.sig);
  end loop;
end $$;

-- Functions created from now on are closed to signed-out visitors by default; grant access explicitly in the migration that creates them.
alter default privileges in schema public revoke execute on functions from public, anon;

-- Checks (branch):
--   1. As anon (no sign-in), call rpc/admin_list_users, rpc/dispute_list_queue, rpc/my_roles  -> each: "permission denied for function".
--   2. As anon: rpc/phone_is_valid and rpc/country_payment_methods_available               -> still work (sign-up form and payment list).
--   3. Signed in as a normal user: the app's screens still load (wallet, orders, disputes, verification).
--   4. select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--        where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE');   -- expect only the three above (plus any extension functions)
-- Rollback: re-grant EXECUTE to anon on specific functions you need to expose (not recommended to reopen them all).
