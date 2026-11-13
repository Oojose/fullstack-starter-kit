-- Shared phone normalizer used by exact-match person lookup. It does not expose a directory.
create or replace function public._norm_phone(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when regexp_replace(coalesce(p, ''), '[^0-9+]', '', 'g') ~ '^\\+[1-9][0-9]{7,14}$' then regexp_replace(p, '[^0-9+]', '', 'g')
    when regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') ~ '^0[789][01][0-9]{8}$' then '+234' || substr(regexp_replace(p, '[^0-9]', '', 'g'), 2)
    when regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') ~ '^234[789][01][0-9]{8}$' then '+' || regexp_replace(p, '[^0-9]', '', 'g')
    else null end;
$$;
revoke all on function public._norm_phone(text) from public, anon;
grant execute on function public._norm_phone(text) to authenticated, service_role;