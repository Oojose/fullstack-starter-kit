-- Complete the audit hash-chain dependency used by the already-deployed MFA-gated verify_audit_chain().
-- Do not replace verify_audit_chain(): its current AAL2 check is newer than the original 2026-11-05 migration.
alter table public.audit_log add column if not exists seq bigint;
alter table public.audit_log add column if not exists prev_hash text;
alter table public.audit_log add column if not exists row_hash text;

create or replace function public.audit_log_row_hash(r public.audit_log)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select encode(
    sha256(convert_to(
      coalesce(r.prev_hash, '') || '|' || r.id::text || '|' || r.seq::text || '|' ||
      coalesce(r.actor_user_id::text, '') || '|' || r.action || '|' || r.entity_type || '|' ||
      coalesce(r.entity_id::text, '') || '|' || coalesce(r.before_state::text, '') || '|' ||
      coalesce(r.after_state::text, '') || '|' || coalesce(r.metadata::text, '{}') || '|' ||
      extract(epoch from r.created_at)::text,
      'UTF8'
    )),
    'hex'
  )
$$;

do $$
declare
  r record;
  v_prev text := null;
  v_seq bigint := 0;
begin
  if exists (select 1 from public.audit_log where row_hash is null) then
    for r in select id from public.audit_log order by created_at, id loop
      v_seq := v_seq + 1;
      update public.audit_log set seq = v_seq, prev_hash = v_prev where id = r.id;
      update public.audit_log a
        set row_hash = public.audit_log_row_hash(a)
        where a.id = r.id
        returning a.row_hash into v_prev;
    end loop;
  end if;
end
$$;

create unique index if not exists audit_log_seq_key on public.audit_log(seq);

create or replace function public.audit_log_chain()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_prev text;
  v_seq bigint;
begin
  perform pg_advisory_xact_lock(hashtext('audit_log_chain'));
  select row_hash, seq into v_prev, v_seq
  from public.audit_log
  order by seq desc
  limit 1;

  new.seq := coalesce(v_seq, 0) + 1;
  new.prev_hash := v_prev;
  new.created_at := coalesce(new.created_at, now());
  new.row_hash := public.audit_log_row_hash(new);
  return new;
end
$$;

drop trigger if exists audit_log_chain_trg on public.audit_log;
create trigger audit_log_chain_trg
before insert on public.audit_log
for each row execute function public.audit_log_chain();

create or replace function public.block_ledger_truncate()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception '% is append-only.', tg_table_name using errcode = 'restrict_violation';
end
$$;

drop trigger if exists audit_log_append_only on public.audit_log;
create trigger audit_log_append_only
before update or delete on public.audit_log
for each row execute function public.block_ledger_mutation();

drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate
before truncate on public.audit_log
for each statement execute function public.block_ledger_truncate();

revoke update, delete, truncate on public.audit_log from anon, authenticated, service_role;
revoke all on function public.audit_log_row_hash(public.audit_log) from public, anon, authenticated;
grant execute on function public.audit_log_row_hash(public.audit_log) to service_role;
