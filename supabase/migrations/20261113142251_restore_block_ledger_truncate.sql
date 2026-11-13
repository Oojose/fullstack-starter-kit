create or replace function public.block_ledger_truncate() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception '% is append-only.', tg_table_name using errcode = 'restrict_violation';
end $$;
revoke all on function public.block_ledger_truncate() from public, anon, authenticated;