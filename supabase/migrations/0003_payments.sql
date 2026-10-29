create table payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  payer_id uuid not null references profiles(id),
  payee_id uuid references profiles(id),
  rail payment_rail not null,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'NGN',
  status payment_status not null default 'pending',
  provider text,
  provider_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz
);
create index payments_order_idx on payments(order_id);
create index payments_payer_idx on payments(payer_id);
create trigger payments_set_updated_at before update on payments for each row execute function set_updated_at();
