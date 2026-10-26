create table channel_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  channel channel_type not null check (channel in ('whatsapp','telegram')),
  external_account_id text,
  external_chat_id text,
  phone_number text,
  username text,
  status channel_conn_status not null default 'pending',
  connected_at timestamptz,
  disconnected_at timestamptz,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, channel)
);
create trigger channel_connections_set_updated_at before update on channel_connections for each row execute function set_updated_at();

-- One row per (user, event_type). Absence of a row = defaults applied in the repository layer.
create table notification_preferences (
  user_id uuid not null references profiles(id) on delete cascade,
  event_type text not null,
  in_app boolean not null default true,
  whatsapp boolean not null default false,
  telegram boolean not null default false,
  email boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, event_type)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  event_type text not null,
  title text not null,
  body text not null,
  related_order_id uuid references orders(id),
  related_deal_id uuid references deals(id),
  related_conversation_id uuid references conversations(id),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications(user_id, created_at desc);

create table notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references notifications(id) on delete cascade,
  channel channel_type not null,
  status delivery_status not null default 'queued',
  provider_message_id text,
  attempt_count integer not null default 0,
  last_error text,
  sent_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger notification_deliveries_set_updated_at before update on notification_deliveries for each row execute function set_updated_at();
