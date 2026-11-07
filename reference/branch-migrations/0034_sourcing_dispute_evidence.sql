-- 0034 — the dispute evidence thread also serves sourcing requests (spec §39).
alter table dispute_entries alter column order_id drop not null;
alter table dispute_entries add column if not exists sourcing_request_id uuid references sourcing_requests(id);
alter table dispute_entries drop constraint if exists dispute_entries_subject_chk;
alter table dispute_entries add constraint dispute_entries_subject_chk check ((order_id is not null)::int + (sourcing_request_id is not null)::int = 1);
alter table dispute_entries drop constraint if exists dispute_entries_author_role_check;
alter table dispute_entries add constraint dispute_entries_author_role_check check (author_role in ('buyer','seller','agent','client','sourcer','admin'));
alter table dispute_entries drop constraint if exists dispute_entries_asked_of_check;
alter table dispute_entries add constraint dispute_entries_asked_of_check check (asked_of is null or asked_of in ('buyer','seller','agent','client','sourcer'));
create index if not exists dispute_entries_sourcing_idx on dispute_entries(sourcing_request_id, created_at);
drop policy if exists dispute_entries_read on dispute_entries;
create policy dispute_entries_read on dispute_entries for select using (
  exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id))
  or exists (select 1 from sourcing_requests r where r.id = sourcing_request_id and auth.uid() in (r.client_id, r.sourcer_id))
  or exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
-- Sourcing evidence photos: admins can read the private bucket too (parties already can via is_sourcing_party).
create policy sourcing_evidence_admin_read on storage.objects for select using (
  bucket_id = 'sourcing-evidence' and exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
