-- "Seen" for messages between a client and their Sourcer. sourcing_messages is append-only (0040), so a read is a separate insert-only row, exactly as for dispute
-- statements (20261106100000). You can record only your own read, of a message you can see; nobody can edit or remove one.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

create table if not exists sourcing_message_reads (
  message_id uuid not null references sourcing_messages(id) on delete cascade,
  user_id uuid not null references profiles(id),
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
GRANT SELECT, INSERT ON public.sourcing_message_reads TO authenticated;
GRANT ALL ON public.sourcing_message_reads TO service_role;

create index if not exists sourcing_message_reads_user_idx on sourcing_message_reads (user_id);

alter table sourcing_message_reads enable row level security;
drop policy if exists sourcing_message_reads_select on sourcing_message_reads;
create policy sourcing_message_reads_select on sourcing_message_reads for select using (exists (select 1 from sourcing_messages m where m.id = message_id));
drop policy if exists sourcing_message_reads_insert on sourcing_message_reads;
create policy sourcing_message_reads_insert on sourcing_message_reads for insert with check (user_id = auth.uid() and exists (select 1 from sourcing_messages m where m.id = message_id));

-- Rows go when their message goes (the request is deleted), so only UPDATE and TRUNCATE are blocked here; a delete of a read on its own is refused by having no policy.
revoke update, truncate on sourcing_message_reads from anon, authenticated, service_role;
revoke delete on sourcing_message_reads from anon, authenticated;

create or replace function public.mark_sourcing_messages_read(p_request uuid) returns int
language sql set search_path = public as $$
  with ins as (
    insert into sourcing_message_reads (message_id, user_id)
    select m.id, auth.uid() from sourcing_messages m
    where m.request_id = p_request and m.sender_id <> auth.uid() and auth.uid() is not null
    on conflict do nothing
    returning 1)
  select count(*)::int from ins
$$;
revoke all on function public.mark_sourcing_messages_read(uuid) from public, anon;
grant execute on function public.mark_sourcing_messages_read(uuid) to authenticated;

-- Checks (branch): as the Sourcer send a message; as the client select mark_sourcing_messages_read('<request>') -> 1, again -> 0; as the Sourcer
-- select * from sourcing_message_reads -> one row for the client. A stranger records nothing. update on sourcing_message_reads -> permission denied.
-- Rollback: drop function mark_sourcing_messages_read(uuid); drop table sourcing_message_reads;
