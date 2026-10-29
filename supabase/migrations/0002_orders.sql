create table orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references profiles(id),
  seller_id uuid not null references profiles(id),
  agent_id uuid references profiles(id),
  status order_status not null default 'DRAFT',
  currency text not null default 'NGN',
  subtotal numeric(14,2) not null,
  fees numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  delivery_deadline date,
  risk_state text not null default 'normal' check (risk_state in ('normal','watch','at_risk')),
  item_summary text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  accepted_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  settled_at timestamptz,
  cancelled_at timestamptz
);
create index orders_buyer_idx on orders(buyer_id);
create index orders_seller_idx on orders(seller_id);
create index orders_agent_idx on orders(agent_id);
create index orders_status_idx on orders(status);
create trigger orders_set_updated_at before update on orders for each row execute function set_updated_at();

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  description text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price > 0),
  currency text not null default 'NGN',
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index order_items_order_idx on order_items(order_id);

create table order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  actor_user_id uuid references profiles(id),
  event_type text not null,
  from_status order_status,
  to_status order_status,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index order_events_order_idx on order_events(order_id);
