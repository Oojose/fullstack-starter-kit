-- Tamper-evident admin audit trail.
-- Dispute tables, the settlement ledger and jury records were already append-only (and dispute_events hash-chained). `audit_log`, which records
-- admin and configuration actions, was not: anyone with write access could edit or delete a row unnoticed. This migration:
--   1. chains every audit row to the one before it (seq + prev_hash + row_hash), so an edit, deletion or insertion in the middle is detectable;
--   2. blocks UPDATE, DELETE and TRUNCATE on audit_log, and on the other record tables, even for the service role;
--   3. adds verify_audit_chain() (admins only) that reports the first broken row.
-- A database owner/superuser can still drop a trigger; that is why the chain exists: removing or editing a row afterwards is visible to verify_audit_chain().
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

alter table audit_log add column if not exists seq bigint;
alter table audit_log add column if not exists prev_hash text;
alter table audit_log add column if not exists row_hash text;

create or replace function audit_log_row_hash(r audit_log) returns text language sql stable as $$
  select encode(sha256(convert_to(
    coalesce(r.prev_hash, '') || '|' || r.id::text || '|' || r.seq::text || '|' || coalesce(r.actor_user_id::text, '') || '|' || r.action || '|' || r.entity_type || '|' ||
    coalesce(r.entity_id::text, '') || '|' || coalesce(r.before_state::text, '') || '|' || coalesce(r.after_state::text, '') || '|' || r.metadata::text || '|' || extract(epoch from r.created_at)::text,
    'UTF8')), 'hex')
$$;

-- One-time back-fill of rows written before this migration (the append-only trigger does not exist yet, so the update is allowed).
do $$
declare r record; v_prev text := null; v_seq bigint := 0;
begin
  if exists (select 1 from audit_log where row_hash is null) then
    for r in select id from audit_log order by created_at, id loop
      v_seq := v_seq + 1;
      update audit_log set seq = v_seq, prev_hash = v_prev where id = r.id;
      update audit_log a set row_hash = audit_log_row_hash(a) where a.id = r.id returning a.row_hash into v_prev;
    end loop;
  end if;
end $$;

create unique index if not exists audit_log_seq_key on audit_log(seq);

-- New rows: serialise on one lock so the chain order is the commit order; take the next seq and the previous hash under that lock.
create or replace function audit_log_chain() returns trigger language plpgsql as $$
declare v_prev text; v_seq bigint;
begin
  perform pg_advisory_xact_lock(hashtext('audit_log_chain'));
  select row_hash, seq into v_prev, v_seq from audit_log order by seq desc limit 1;
  new.seq := coalesce(v_seq, 0) + 1;
  new.prev_hash := v_prev;
  new.created_at := coalesce(new.created_at, now());
  new.row_hash := audit_log_row_hash(new);
  return new;
end $$;
drop trigger if exists audit_log_chain_trg on audit_log;
create trigger audit_log_chain_trg before insert on audit_log for each row execute function audit_log_chain();

-- Append-only: no edit, no delete, no truncate.
create or replace function block_ledger_truncate() returns trigger language plpgsql as $$
begin raise exception '% is append-only.', tg_table_name using errcode = 'restrict_violation'; end $$;

do $$
declare t text;
begin
  foreach t in array array['audit_log','dispute_events','dispute_entries','dispute_evidence','dispute_messages','dispute_proposal_responses','jury_votes','jury_decisions','settlements','settlement_lines'] loop
    if to_regclass('public.' || t) is not null then
      if t = 'audit_log' then
        execute 'drop trigger if exists audit_log_append_only on audit_log';
        execute 'create trigger audit_log_append_only before update or delete on audit_log for each row execute function block_ledger_mutation()';
      end if;
      execute format('drop trigger if exists %I on %I', t || '_no_truncate', t);
      execute format('create trigger %I before truncate on %I for each statement execute function block_ledger_truncate()', t || '_no_truncate', t);
      execute format('revoke update, delete, truncate on %I from anon, authenticated, service_role', t);
    end if;
  end loop;
end $$;

-- Admin check: returns the first broken row, or no rows when the whole chain is intact.
create or replace function verify_audit_chain() returns table (broken_seq bigint, reason text)
language plpgsql stable security definer set search_path = public as $$
declare r audit_log; v_prev text := null; v_expect bigint := 0;
begin
  if not exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin) and auth.role() <> 'service_role' then
    raise exception 'Only platform admins can verify the audit trail.' using errcode = 'insufficient_privilege';
  end if;
  for r in select * from audit_log order by seq loop
    v_expect := v_expect + 1;
    if r.seq <> v_expect then broken_seq := r.seq; reason := 'a row is missing or out of order before this one'; return next; return; end if;
    if r.prev_hash is distinct from v_prev then broken_seq := r.seq; reason := 'link to the previous row does not match'; return next; return; end if;
    if r.row_hash is distinct from audit_log_row_hash(r) then broken_seq := r.seq; reason := 'this row was changed after it was written'; return next; return; end if;
    v_prev := r.row_hash;
  end loop;
end $$;
revoke all on function verify_audit_chain() from public, anon;
grant execute on function verify_audit_chain() to authenticated, service_role;

-- Checks (branch):
--   1. insert a row through an admin action; select seq, prev_hash, row_hash from audit_log order by seq desc limit 2 -> prev_hash of the new row = row_hash of the one before.
--   2. update audit_log set action='x' where true;  -> ERROR audit_log is append-only.   delete from audit_log; truncate audit_log; -> same.
--   3. select * from verify_audit_chain();  -> no rows.   (As a superuser, disable the trigger, edit a row, re-enable: verify_audit_chain() names that seq.)
--   4. As a normal user: select verify_audit_chain(); -> insufficient_privilege.
-- Rollback: drop the triggers audit_log_chain_trg, audit_log_append_only and *_no_truncate; drop function verify_audit_chain(), audit_log_chain(), audit_log_row_hash(audit_log), block_ledger_truncate(); grant update, delete on the tables back if ever needed.
