-- 0022: contract terms (mutual 24h inspection agreement), delivery-fee share, delivery agent selection,
-- delivery evidence + buyer receipt confirmation, agent capabilities. Spec §4-§8.

alter table agent_profiles add column if not exists capabilities text[] not null default '{deal_broker}'
  check (capabilities <@ array['deal_broker','delivery']::text[] and cardinality(capabilities) > 0);
update agent_profiles set capabilities = array_append(capabilities, 'delivery')
  where vehicle_type is not null and not ('delivery' = any(capabilities));

alter table orders
  add column if not exists inspection_period_enabled boolean not null default false,
  add column if not exists inspection_buyer_agreed_at timestamptz,
  add column if not exists inspection_seller_agreed_at timestamptz,
  add column if not exists receipt_confirmed_at timestamptz,
  add column if not exists receipt_method text check (receipt_method in ('otp','in_app','signature')),
  add column if not exists inspection_released_early_at timestamptz,
  add column if not exists fee_share_paid_at timestamptz,
  add column if not exists delivery_selection_mode text not null default 'tes_auto'
    check (delivery_selection_mode in ('seller_selects','buyer_seller_agree','tes_auto','tes_recommended')),
  add column if not exists selected_delivery_agent_id uuid references profiles(id),
  add column if not exists delivery_agent_agreed_by_buyer boolean not null default false,
  add column if not exists delivery_agent_agreed_by_seller boolean not null default false,
  add column if not exists delivery_requirements text,
  add column if not exists special_handling_instructions text,
  add column if not exists contract_version int not null default 1,
  add column if not exists contract_snapshot jsonb,
  add column if not exists handover_otp_hash text,
  add column if not exists handover_otp_expires_at timestamptz;

-- inspection_period_enabled can never be true unless BOTH parties agreed. Silence is not agreement.
create or replace function orders_inspection_flag() returns trigger language plpgsql as $$
begin
  new.inspection_period_enabled := (new.inspection_buyer_agreed_at is not null and new.inspection_seller_agreed_at is not null);
  return new;
end $$;
drop trigger if exists orders_inspection_flag_trg on orders;
create trigger orders_inspection_flag_trg before insert or update on orders for each row execute function orders_inspection_flag();

-- Widen the contract lock: once funded, agreement state, fee payer, fee and selected agent are frozen.
create or replace function orders_contract_immutable() returns trigger language plpgsql as $$
begin
  if old.status in ('FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW','DISPUTED','SETTLED','CLOSED','RESOLVED','REFUNDED') then
    if new.platform_commission_pct is distinct from old.platform_commission_pct
       or new.total is distinct from old.total
       or new.inspection_hours is distinct from old.inspection_hours
       or new.inspection_buyer_agreed_at is distinct from old.inspection_buyer_agreed_at
       or new.inspection_seller_agreed_at is distinct from old.inspection_seller_agreed_at
       or new.fee_payer is distinct from old.fee_payer
       or new.delivery_fee is distinct from old.delivery_fee
       or new.selected_delivery_agent_id is distinct from old.selected_delivery_agent_id
       or new.contract_snapshot is distinct from old.contract_snapshot
    then raise exception 'Contract terms are locked once an order is funded.' using errcode = 'check_violation'; end if;
  end if;
  return new;
end $$;

-- Append-only record of who agreed to what, in which contract version.
create table if not exists contract_participant_agreements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  user_id uuid not null references profiles(id),
  party text not null check (party in ('buyer','seller')),
  term text not null check (term in ('inspection_period','delivery_agent')),
  agreed boolean not null,
  contract_version int not null default 1,
  agreed_at timestamptz not null default now()
);
create index if not exists cpa_order_idx on contract_participant_agreements(order_id);
create table if not exists contract_versions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  version int not null, snapshot jsonb not null, created_by uuid references profiles(id),
  created_at timestamptz not null default now(), unique (order_id, version)
);
create trigger cpa_append_only before update or delete on contract_participant_agreements for each row execute function block_ledger_mutation();
create trigger contract_versions_append_only before update or delete on contract_versions for each row execute function block_ledger_mutation();

-- Delivery evidence: agent attestation + the buyer's own receipt confirmation (agent can never stand in for the buyer).
create table if not exists delivery_evidence (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  agent_id uuid references profiles(id),
  recorded_by uuid not null references profiles(id),
  kind text not null check (kind in ('agent_handover','seller_self_delivery')),
  delivered_at timestamptz not null default now(),
  otp_verified boolean not null default false,
  quantity_delivered numeric, condition text not null default 'unknown' check (condition in ('good','damaged','partial','unknown')),
  damaged_flag boolean not null default false, note text, photo_path text, latitude numeric, longitude numeric,
  created_at timestamptz not null default now()
);
create unique index if not exists delivery_evidence_one_per_order on delivery_evidence(order_id);
create table if not exists delivery_receipt_confirmations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id),     -- one confirmation per order: a second attempt cannot create another
  buyer_id uuid not null references profiles(id),
  method text not null check (method in ('otp','in_app','signature')),
  confirmed_at timestamptz not null default now(),
  quantity_confirmed numeric, condition text, damaged_flag boolean not null default false, note text, photo_path text, signature_path text
);
create trigger delivery_evidence_append_only before update or delete on delivery_evidence for each row execute function block_ledger_mutation();
create trigger receipts_append_only before update or delete on delivery_receipt_confirmations for each row execute function block_ledger_mutation();

alter table contract_participant_agreements enable row level security;
alter table contract_versions enable row level security;
alter table delivery_evidence enable row level security;
alter table delivery_receipt_confirmations enable row level security;
create policy cpa_participant on contract_participant_agreements for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id)));
create policy cv_participant on contract_versions for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id)));
create policy de_participant on delivery_evidence for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));
create policy drc_participant on delivery_receipt_confirmations for select using (exists (select 1 from orders o where o.id = order_id and auth.uid() in (o.buyer_id, o.seller_id, o.agent_id)));

drop view if exists order_summaries;
create view order_summaries with (security_invoker = true) as
  select o.*, b.display_name as buyer_name, s.display_name as seller_name
  from orders o join profiles b on b.id = o.buyer_id join profiles s on s.id = o.seller_id;
