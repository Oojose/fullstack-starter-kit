-- Restore private, append-only receipt storage and receipt numbering.
-- This does not change commission rates, fee waivers, or settlement allocations.
create sequence if not exists public.receipt_number_seq;

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  order_id uuid references public.orders(id) on delete restrict,
  sourcing_request_id uuid references public.sourcing_requests(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  role text not null check (role in ('buyer', 'seller', 'delivery_agent', 'deal_agent', 'client', 'sourcer')),
  currency text not null,
  lines jsonb not null,
  total_minor bigint not null check (total_minor >= 0),
  fee_waiver text,
  issued_at timestamptz not null default now(),
  emailed_at timestamptz,
  email_attempts integer not null default 0,
  last_email_error text,
  constraint receipts_subject_chk check (num_nonnulls(order_id, sourcing_request_id) = 1),
  unique (order_id, user_id, role)
);

create index if not exists receipts_user_issued_idx on public.receipts(user_id, issued_at desc);
create index if not exists receipts_unsent_idx on public.receipts(issued_at) where emailed_at is null;
create unique index if not exists receipts_sourcing_user_role_key
  on public.receipts(sourcing_request_id, user_id, role) where sourcing_request_id is not null;
create index if not exists receipts_sourcing_idx
  on public.receipts(sourcing_request_id) where sourcing_request_id is not null;

alter table public.receipts enable row level security;
drop policy if exists receipts_select_own on public.receipts;
create policy receipts_select_own on public.receipts
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.receipts from anon;
revoke insert, update, delete on public.receipts from authenticated;
grant select on public.receipts to authenticated;

create or replace function public.next_receipt_no() returns text
language sql security definer set search_path = public, pg_temp as $$
  select 'TES-' || to_char(now() at time zone 'utc', 'YYYY') || '-' || lpad(nextval('public.receipt_number_seq')::text, 6, '0');
$$;
revoke all on function public.next_receipt_no() from public, anon, authenticated;
grant execute on function public.next_receipt_no() to service_role;
