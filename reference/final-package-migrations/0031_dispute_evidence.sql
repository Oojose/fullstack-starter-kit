-- 0031 — dispute evidence workflow (spec §39). Append-only thread per disputed order.
create table if not exists dispute_entries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  author_id uuid not null references profiles(id),
  author_role text not null check (author_role in ('buyer','seller','agent','admin')),
  kind text not null check (kind in ('statement','info_request')),
  body text not null default '' check (char_length(body) <= 2000),
  evidence jsonb not null default '[]',
  asked_of text check (asked_of in ('buyer','seller','agent')),
  created_at timestamptz not null default now(),
  check (kind <> 'info_request' or (asked_of is not null and author_role = 'admin'))
);
create index if not exists dispute_entries_order_idx on dispute_entries(order_id, created_at);
create trigger dispute_entries_append_only before update or delete on dispute_entries for each row execute function block_ledger_mutation();
alter table dispute_entries enable row level security;
-- Parties and admins read the thread; every write goes through the add-dispute-entry function (service role).
create policy dispute_entries_read on dispute_entries for select using (
  exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id))
  or exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
-- Dispute photos live in the same private bucket as handover photos (folder = order id); admins may read them too.
create policy delivery_evidence_admin_read on storage.objects for select using (
  bucket_id = 'delivery-evidence' and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
-- Parties may also upload while the order is disputed (the seller is not covered by the handover write policy).
create policy delivery_evidence_dispute_write on storage.objects for insert with check (
  bucket_id = 'delivery-evidence' and exists (select 1 from orders o where o.id = ((storage.foldername(name))[1])::uuid and o.status = 'DISPUTED' and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));

-- Realtime (§45): sourcing screens and dispute threads update without a refresh. RLS still filters every payload.
do $$ declare t text; begin
  foreach t in array array['sourcing_requests','sourcing_events','sourcing_verifications','sourcing_messages','sourcing_offers','dispute_entries'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
