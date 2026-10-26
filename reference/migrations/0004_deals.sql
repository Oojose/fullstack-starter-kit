create table deals (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references profiles(id),
  buyer_id uuid not null references profiles(id),
  seller_id uuid not null references profiles(id),
  order_id uuid references orders(id),
  status deal_status not null default 'prospecting',
  estimated_value numeric(14,2) not null,
  currency text not null default 'NGN',
  commission_pct numeric(5,2) not null,
  commission_amount numeric(14,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index deals_agent_idx on deals(agent_id);
create index deals_buyer_idx on deals(buyer_id);
create index deals_seller_idx on deals(seller_id);
create trigger deals_set_updated_at before update on deals for each row execute function set_updated_at();

create table deal_events (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  actor_user_id uuid references profiles(id),
  event_type text not null,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index deal_events_deal_idx on deal_events(deal_id);
