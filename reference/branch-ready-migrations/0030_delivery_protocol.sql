-- 0030 — delivery confirmation protocol (spec §5, §7).
-- The agent's handover report and the buyer's receipt report stay separate rows. Flags derived from them are advisory only.
alter table delivery_evidence
  add column if not exists recipient_name text,
  add column if not exists signature_data text check (signature_data is null or (signature_data like 'data:image/png;base64,%' and length(signature_data) <= 40000)),
  add column if not exists evidence jsonb not null default '[]',
  add column if not exists location_accuracy_m numeric;
alter table delivery_receipt_confirmations
  add column if not exists evidence jsonb not null default '[]';

-- One read for everything the order screens need beyond order_summaries. security_invoker: RLS on the base tables applies.
drop view if exists order_extras;
create view order_extras with (security_invoker = true) as
select o.id as order_id,
  coalesce((select sum(i.quantity) from order_items i where i.order_id = o.id), 1) as quantity,
  o.delivery_requirements, o.special_handling_instructions as special_handling,
  o.delivery_latitude, o.delivery_longitude,
  (select to_jsonb(e) - 'photo_path' from (select condition, quantity_delivered, recipient_name, note, (signature_data is not null) as has_signature, signature_data, evidence, latitude, longitude, location_accuracy_m, created_at as recorded_at from delivery_evidence d where d.order_id = o.id limit 1) e) as handover,
  (select to_jsonb(r) from (select quantity_confirmed, condition, note, confirmed_at as recorded_at from delivery_receipt_confirmations c where c.order_id = o.id limit 1) r) as receipt
from orders o;
grant select on order_extras to authenticated;

-- Private bucket for handover / receipt photos. Folder = order id; only that order's buyer, seller and agent can read or write.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('delivery-evidence', 'delivery-evidence', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
  on conflict (id) do nothing;
create policy delivery_evidence_read on storage.objects for select using (
  bucket_id = 'delivery-evidence' and exists (select 1 from orders o where o.id = ((storage.foldername(name))[1])::uuid and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
create policy delivery_evidence_write on storage.objects for insert with check (
  bucket_id = 'delivery-evidence' and exists (select 1 from orders o where o.id = ((storage.foldername(name))[1])::uuid and auth.uid() in (o.buyer_id, o.agent_id)));
