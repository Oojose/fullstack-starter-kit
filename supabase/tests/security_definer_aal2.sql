begin;
select plan(4);

set local app.admin_mfa = 'off';
select is(public.admin_session_ok(), false, 'caller-set admin_mfa GUC cannot bypass AAL2');

set local request.jwt.claims = '{"aal":"aal2"}';
select is(public.admin_session_ok(), true, 'AAL2 claim satisfies admin session gate');

select is(
  (select count(*)::integer
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosecdef
     and p.proconfig @> array['search_path=public']::text[]
     and not p.proconfig @> array['search_path=public, pg_temp']::text[]),
  0,
  'no SECURITY DEFINER function keeps the public-only search_path'
);

select is(
  (select count(*)::integer
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosecdef
     and has_function_privilege('anon', p.oid, 'EXECUTE')),
  0,
  'no public SECURITY DEFINER function is executable by anon'
);

select * from finish();
rollback;
