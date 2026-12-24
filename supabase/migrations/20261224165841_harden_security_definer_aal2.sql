-- Harden SECURITY DEFINER resolution and make the admin MFA gate non-overridable.
-- Only functions whose sole path setting was exactly "public" are changed.
do $migration$
declare
  target record;
begin
  for target in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proconfig @> array['search_path=public']::text[]
  loop
    execute format('alter function %s set search_path = public, pg_temp', target.signature);
  end loop;
end
$migration$;

create or replace function public.admin_session_ok()
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select public.session_has_second_step();
$function$;

comment on function public.admin_session_ok() is
  'Admin and staff actions require a verified AAL2 session; caller-set custom GUCs cannot bypass MFA.';
