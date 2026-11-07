-- Receipts for every way money leaves escrow, not only a completed order: dispute decisions, and sourcing requests (completed, decided by TES, or refunded).
-- A receipt now belongs to an order OR a sourcing request, and the roles gain 'client' and 'sourcer'. Existing receipts are untouched.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

alter table receipts add column if not exists sourcing_request_id uuid references sourcing_requests(id) on delete restrict;
alter table receipts alter column order_id drop not null;

alter table receipts drop constraint if exists receipts_subject_chk;
alter table receipts add constraint receipts_subject_chk check (num_nonnulls(order_id, sourcing_request_id) = 1);

alter table receipts drop constraint if exists receipts_role_check;
alter table receipts add constraint receipts_role_check check (role in ('buyer', 'seller', 'delivery_agent', 'deal_agent', 'client', 'sourcer'));

-- Issuing twice (a retried settlement) is a no-op, for sourcing requests as it already is for orders.
create unique index if not exists receipts_sourcing_user_role_key on receipts (sourcing_request_id, user_id, role) where sourcing_request_id is not null;
create index if not exists receipts_sourcing_idx on receipts (sourcing_request_id) where sourcing_request_id is not null;

-- Checks (branch):
--   1. insert a receipt with both order_id and sourcing_request_id, or with neither -> receipts_subject_chk fails.
--   2. insert a 'client' receipt for a sourcing request twice -> second insert raises 23505 (unique).
--   3. existing order receipts still list in the app.
-- Rollback: drop the index and constraints above; delete from receipts where sourcing_request_id is not null; alter column order_id set not null; drop column sourcing_request_id;
--           restore the four-role check.
