-- One TES conversation per context; channel is metadata on the message, never a separate source of truth.
create table conversations (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid references profiles(id),
  seller_id uuid references profiles(id),
  agent_id uuid references profiles(id),
  order_id uuid references orders(id),
  deal_id uuid references deals(id),
  subject text,
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz
);
create index conversations_order_idx on conversations(order_id);
create index conversations_deal_idx on conversations(deal_id);
create trigger conversations_set_updated_at before update on conversations for each row execute function set_updated_at();

create table conversation_participants (
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  participant_role user_role not null,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (conversation_id, user_id)
);
create index conv_participants_user_idx on conversation_participants(user_id);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender_user_id uuid references profiles(id),
  direction message_direction not null,
  channel channel_type not null default 'in_app',
  body text not null,
  message_type text not null default 'text',
  provider_message_id text,
  provider_thread_id text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz
);
create index messages_conversation_idx on messages(conversation_id, created_at);
create unique index messages_provider_dedupe_idx on messages(channel, provider_message_id) where provider_message_id is not null;

-- Keep conversations.last_message_at current for cheap "recent conversations" sorting.
create function touch_conversation() returns trigger language plpgsql as $$
begin
  update conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;
create trigger messages_touch_conversation after insert on messages for each row execute function touch_conversation();
