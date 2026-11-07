-- "Seen by" for dispute and sourcing-dispute statements.
-- dispute_entries is append-only on purpose (it is evidence), so a read receipt cannot be a column on it. Instead each reader adds one row to this
-- insert-only table. Nobody can add a row for someone else, edit it or remove it, so "seen" is as trustworthy as the evidence itself.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

create table if not exists dispute_entry_reads (
  entry_id uuid not null references dispute_entries(id),
  user_id uuid not null references profiles(id),
  read_at timestamptz not null default now(),
  primary key (entry_id, user_id)
);
GRANT SELECT, INSERT ON public.dispute_entry_reads TO authenticated;
GRANT ALL ON public.dispute_entry_reads TO service_role;

create index if not exists dispute_entry_reads_user_idx on dispute_entry_reads (user_id);

alter table dispute_entry_reads enable row level security;
-- Anyone who can see a statement can see who has seen it. (The subquery runs under dispute_entries' own row-level security.)
drop policy if exists dispute_entry_reads_select on dispute_entry_reads;
create policy dispute_entry_reads_select on dispute_entry_reads for select using (exists (select 1 from dispute_entries e where e.id = entry_id));
-- You may record only your own read, and only of a statement you can see.
drop policy if exists dispute_entry_reads_insert on dispute_entry_reads;
create policy dispute_entry_reads_insert on dispute_entry_reads for insert with check (user_id = auth.uid() and exists (select 1 from dispute_entries e where e.id = entry_id));

drop trigger if exists dispute_entry_reads_append_only on dispute_entry_reads;
create trigger dispute_entry_reads_append_only before update or delete on dispute_entry_reads for each row execute function block_ledger_mutation();
drop trigger if exists dispute_entry_reads_no_truncate on dispute_entry_reads;
create trigger dispute_entry_reads_no_truncate before truncate on dispute_entry_reads for each statement execute function block_ledger_truncate();
revoke update, delete, truncate on dispute_entry_reads from anon, authenticated, service_role;

-- "I have opened this dispute": records a read for every statement in it that someone else wrote. Runs as the caller, so row-level security decides
-- which statements are visible; a stranger records nothing. Safe to call repeatedly.
create or replace function public.mark_dispute_entries_read(p_subject uuid) returns int
language sql set search_path = public as $$
  with ins as (
    insert into dispute_entry_reads (entry_id, user_id)
    select e.id, auth.uid() from dispute_entries e
    where (e.order_id = p_subject or e.sourcing_request_id = p_subject) and e.author_id <> auth.uid() and auth.uid() is not null
    on conflict do nothing
    returning 1)
  select count(*)::int from ins
$$;
revoke all on function public.mark_dispute_entries_read(uuid) from public, anon;
grant execute on function public.mark_dispute_entries_read(uuid) to authenticated;

-- Checks (branch):
--   1. As the seller, post a statement. As the buyer: select mark_dispute_entries_read('<order id>') -> 1; again -> 0.
--   2. As the seller: select * from dispute_entry_reads -> one row, user_id = buyer. The buyer's own statements never get a row from the buyer.
--   3. As a stranger: mark_dispute_entries_read('<order id>') -> 0. update/delete on dispute_entry_reads -> "append-only".
-- Rollback: drop function mark_dispute_entries_read(uuid); drop table dispute_entry_reads;
