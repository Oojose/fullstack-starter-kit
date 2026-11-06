-- TES 2.0 Phase 2 — core schema. Individual accounts, three roles, no tenants/orgs.
create extension if not exists "pgcrypto";

create type user_role as enum ('buyer', 'seller', 'agent');
create type verification_status as enum ('unverified', 'pending', 'verified');

create type order_status as enum (
  'DRAFT','SUBMITTED','APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK',
  'DELIVERED_PENDING_REVIEW','DISPUTED','SETTLED','CLOSED','REJECTED','CANCELLED','REFUNDED','RESOLVED'
);
create type payment_rail as enum ('bank_transfer','card','mobile_money','escrow_ton');
create type payment_status as enum ('pending','processing','settled','failed');
create type deal_status as enum ('prospecting','negotiating','order_placed','in_progress','completed','fell_through');
create type channel_type as enum ('in_app','whatsapp','telegram','email','system');
create type message_direction as enum ('inbound','outbound','system');
create type channel_conn_status as enum ('pending','connected','disconnected','failed');
create type delivery_status as enum ('queued','sent','delivered','failed');

-- ---------------------------------------------------------------- profiles
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role user_role not null,
  display_name text not null,
  email text,
  phone text,
  country text,
  avatar_url text,
  verification_status verification_status not null default 'unverified',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table buyer_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  buyer_name text not null,
  country text,
  default_currency text not null default 'NGN',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table seller_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  business_name text not null,
  categories text[] not null default '{}',
  country text,
  lead_time_days integer not null default 5,
  verification_status verification_status not null default 'pending',
  on_time_rate numeric(5,4) not null default 0,
  trust_score numeric(5,2) not null default 0,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table agent_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  display_name text not null,
  commission_default_pct numeric(5,2) not null default 2.5,
  verification_status verification_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bootstraps profile row on signup; role/display_name come from auth signup metadata.
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, role, display_name, email)
  values (
    new.id,
    coalesce((new.raw_user_meta_data->>'role')::user_role, 'buyer'),
    coalesce(new.raw_user_meta_data->>'display_name', new.email),
    new.email
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

create function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

create trigger profiles_set_updated_at before update on profiles for each row execute function set_updated_at();
create trigger buyer_profiles_set_updated_at before update on buyer_profiles for each row execute function set_updated_at();
create trigger seller_profiles_set_updated_at before update on seller_profiles for each row execute function set_updated_at();
create trigger agent_profiles_set_updated_at before update on agent_profiles for each row execute function set_updated_at();
