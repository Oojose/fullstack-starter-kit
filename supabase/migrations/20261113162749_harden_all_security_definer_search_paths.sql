-- Harden every public SECURITY DEFINER function that still used only the public schema.
-- Explicitly placing pg_temp last prevents temporary objects from shadowing public objects.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proconfig @> array['search_path=public']
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.signature);
  end loop;
end $$;
