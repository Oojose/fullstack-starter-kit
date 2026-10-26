-- 0024: Sourcer role — profiles, service areas, markets, requests, offers, quotes, verification, external
-- sellers + purchase evidence, in-app call sessions, configurable category schemas and dispatch weights. Spec §14-§35.

create table if not exists markets (
  id text primary key, name text not null, aliases text[] not null default '{}',
  country text not null check (country ~ '^[A-Z]{2}$'), state text not null, lga text not null, city text not null,
  latitude numeric, longitude numeric, is_active boolean not null default true
);
create table if not exists category_schemas (
  id text primary key, label text not null, fields jsonb not null default '[]', allow_custom_attributes boolean not null default true,
  is_active boolean not null default true, updated_at timestamptz not null default now()
);
insert into category_schemas(id, label, allow_custom_attributes) values
  ('electronics','Electronics',true),('food','Food',true),('meat','Meat',true),('general','General goods',true) on conflict do nothing;

create table if not exists sourcer_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  display_name text not null, verification_status verification_status not null default 'pending',
  categories text[] not null default '{}', languages text[] not null default '{en}', handling text[] not null default '{}',
  is_available boolean not null default true, delivery_coordination boolean not null default false,
  notification_channels text[] not null default '{in_app}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists sourcer_service_areas (
  id uuid primary key default gen_random_uuid(),
  sourcer_id uuid not null references sourcer_profiles(user_id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{2}$'), state text not null, lga text, city text,
  market_id text references markets(id), service_radius_km numeric check (service_radius_km is null or service_radius_km > 0),
  unique (sourcer_id, country, state, lga, city, market_id)
);
create table if not exists worker_performance_metrics (
  user_id uuid not null references profiles(id) on delete cascade, kind text not null check (kind in ('sourcer','delivery')),
  offered int not null default 0, accepted int not null default 0, rejected int not null default 0, expired int not null default 0,
  cancelled_after_accept int not null default 0, completed int not null default 0, failed int not null default 0, disputes int not null default 0,
  avg_response_minutes numeric, avg_completion_minutes numeric, rating numeric check (rating between 0 and 5), last_failure_at timestamptz,
  updated_at timestamptz not null default now(), primary key (user_id, kind)
);
create table if not exists sourcer_dispatch_weight_configs (
  id uuid primary key default gen_random_uuid(), weights jsonb not null, is_active boolean not null default false,
  created_by uuid references profiles(id), note text, created_at timestamptz not null default now()
);
create unique index if not exists sourcer_weights_one_active on sourcer_dispatch_weight_configs(is_active) where is_active;

create table if not exists sourcing_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references profiles(id), client_role text not null check (client_role in ('buyer','seller','agent')),
  category text not null, product_type text not null, description text not null,
  quantity numeric not null check (quantity > 0), unit text,
  attributes jsonb not null default '{}', custom_attributes jsonb not null default '[]',
  market_id text references markets(id), preferred_market_text text,
  country text not null check (country ~ '^[A-Z]{2}$'), state text, lga text, city text,    -- request location WINS over the client's home location
  budget_minor bigint check (budget_minor > 0), max_budget_minor bigint check (max_budget_minor > 0), currency text not null check (currency ~ '^[A-Z]{3}$'),
  required_by date, delivery_destination jsonb not null default '{}',
  verification_requirements text[] not null default '{}', bargaining_mode text not null default 'sourcer' check (bargaining_mode in ('sourcer','client','both')),
  instructions text, notes text, preferred_sourcer_id uuid references profiles(id), communication_preference text not null default 'in_app',
  status text not null default 'DRAFT' check (status in ('DRAFT','SUBMITTED','MATCHING','SOURCER_OFFERED','SOURCER_ACCEPTED','VERIFYING','NEGOTIATING','QUOTE_READY','CLIENT_APPROVAL_REQUIRED','FUNDED','PROCUREMENT_IN_PROGRESS','PURCHASED','DELIVERY_PENDING','IN_TRANSIT','DELIVERED_PENDING_RECEIPT','RECEIPT_CONFIRMED','INSPECTION_PERIOD_ACTIVE','SETTLEMENT_READY','SETTLED','CLOSED','REJECTED','CANCELLED','EXPIRED','DISPUTED','PROCUREMENT_FAILED','DELIVERY_FAILED','REFUNDED','RESOLVED')),
  sourcer_id uuid references profiles(id), reserved_minor bigint not null default 0 check (reserved_minor >= 0),
  inspection_period_enabled boolean not null default false, receipt_confirmed_at timestamptz, delivery_order_id uuid references orders(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists sourcing_client_idx on sourcing_requests(client_id, status);
create index if not exists sourcing_sourcer_idx on sourcing_requests(sourcer_id, status);
create table if not exists sourcing_items (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id) on delete cascade,
  description text not null, quantity numeric not null check (quantity > 0), unit text, attributes jsonb not null default '{}'
);
create table if not exists sourcing_offers (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id) on delete cascade,
  sourcer_id uuid not null references profiles(id), rank int not null, score numeric not null, score_breakdown jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','offered','accepted','rejected','expired','cancelled')),
  expected_fee_minor bigint, offered_at timestamptz, responded_at timestamptz, expires_at timestamptz, reject_reason text,
  unique (request_id, sourcer_id)
);
create table if not exists sourcing_events (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  actor_id uuid references profiles(id), from_status text, to_status text not null, reason text, metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table if not exists sourcing_quotes (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  version int not null, proposed_by uuid not null references profiles(id), proposer_role text not null check (proposer_role in ('sourcer','client')),
  goods_cost_minor bigint not null check (goods_cost_minor >= 0), sourcer_fee_minor bigint not null check (sourcer_fee_minor >= 0),
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0), platform_fee_minor bigint not null default 0 check (platform_fee_minor >= 0),
  charges_minor bigint not null default 0 check (charges_minor >= 0), quantity numeric, delivery_terms text, quality_terms text, seller_terms text,
  expires_at timestamptz, parent_quote_id uuid references sourcing_quotes(id), created_at timestamptz not null default now(),
  unique (request_id, version)
);
create table if not exists sourcing_quote_responses (        -- accept / reject / counter recorded separately: quotes stay immutable
  id uuid primary key default gen_random_uuid(), quote_id uuid not null references sourcing_quotes(id), responder_id uuid not null references profiles(id),
  decision text not null check (decision in ('accepted','rejected','countered','expired')), created_at timestamptz not null default now(), snapshot jsonb
);
create unique index if not exists one_acceptance_per_quote on sourcing_quote_responses(quote_id) where decision = 'accepted';
create table if not exists sourcing_verifications (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  sourcer_id uuid not null references profiles(id), client_id uuid not null references profiles(id),
  target_item text not null, evidence jsonb not null default '[]', notes text,
  outcome text not null default 'pending' check (outcome in ('pending','verified_by_sourcer','rejected_by_sourcer','more_evidence_requested')),
  client_ack text not null default 'pending' check (client_ack in ('pending','approved','rejected','more_evidence','negotiate','change_spec')),
  created_at timestamptz not null default now(), acknowledged_at timestamptz
);
create table if not exists external_sellers (
  id uuid primary key default gen_random_uuid(), created_by uuid not null references profiles(id),
  name text not null, business_name text, market_id text references markets(id), location text, phone text, categories text[] not null default '{}',
  linked_seller_id uuid references profiles(id), created_at timestamptz not null default now()
);
create table if not exists external_purchase_records (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id),
  external_seller_id uuid not null references external_sellers(id), recorded_by uuid not null references profiles(id),
  purchase_date date not null, amount_minor bigint not null check (amount_minor >= 0), currency text not null,
  payment_method text not null check (payment_method in ('cash','bank_transfer','pos','other')), receipt_number text, product text, notes text,
  external_seller_payment_status text not null default 'pending' check (external_seller_payment_status in ('not_required','pending','paid','partially_paid','disputed','unknown')),
  created_at timestamptz not null default now()
);
create table if not exists external_purchase_evidence (
  id uuid primary key default gen_random_uuid(), record_id uuid not null references external_purchase_records(id),
  kind text not null check (kind in ('receipt','bank_transfer_proof','pos_receipt','cash_receipt','invoice','other')),
  storage_path text not null, uploaded_by uuid not null references profiles(id), created_at timestamptz not null default now()
);
create table if not exists dispatch_scores (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('sourcer','delivery')), subject_id uuid not null,
  request_id uuid, order_id uuid, score numeric not null, breakdown jsonb not null default '{}', computed_at timestamptz not null default now()
);
create table if not exists call_sessions (               -- in-app voice/video abstraction; NO recording columns by design
  id uuid primary key default gen_random_uuid(), conversation_id uuid references conversations(id),
  sourcing_request_id uuid references sourcing_requests(id), order_id uuid references orders(id), deal_id uuid references deals(id),
  kind text not null check (kind in ('voice','video')), provider text not null default 'unconfigured',
  status text not null default 'created' check (status in ('created','ringing','active','ended','missed','failed')),
  created_by uuid not null references profiles(id), started_at timestamptz, ended_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists call_participants (
  call_id uuid not null references call_sessions(id) on delete cascade, user_id uuid not null references profiles(id),
  consent_at timestamptz, joined_at timestamptz, left_at timestamptz, primary key (call_id, user_id)
);
create table if not exists message_attachments (
  id uuid primary key default gen_random_uuid(), message_id uuid not null references messages(id) on delete cascade,
  storage_path text not null, mime_type text, size_bytes bigint, created_at timestamptz not null default now()
);

-- Immutable histories
create trigger sourcing_events_append_only before update or delete on sourcing_events for each row execute function block_ledger_mutation();
create trigger sourcing_quotes_append_only before update or delete on sourcing_quotes for each row execute function block_ledger_mutation();
create trigger sourcing_quote_responses_append_only before update or delete on sourcing_quote_responses for each row execute function block_ledger_mutation();

-- RLS: deny by default; writes happen only in Edge Functions (service role).
alter table markets enable row level security; alter table category_schemas enable row level security;
alter table sourcer_profiles enable row level security; alter table sourcer_service_areas enable row level security;
alter table worker_performance_metrics enable row level security; alter table sourcer_dispatch_weight_configs enable row level security;
alter table sourcing_requests enable row level security; alter table sourcing_items enable row level security; alter table sourcing_offers enable row level security;
alter table sourcing_events enable row level security; alter table sourcing_quotes enable row level security; alter table sourcing_quote_responses enable row level security;
alter table sourcing_verifications enable row level security; alter table external_sellers enable row level security;
alter table external_purchase_records enable row level security; alter table external_purchase_evidence enable row level security;
alter table dispatch_scores enable row level security; alter table call_sessions enable row level security;
alter table call_participants enable row level security; alter table message_attachments enable row level security;

create policy markets_read on markets for select using (auth.uid() is not null);
create policy category_schemas_read on category_schemas for select using (auth.uid() is not null and is_active);
create policy sourcer_profiles_read on sourcer_profiles for select using (auth.uid() is not null);          -- the client must see a Sourcer's identity before engaging
create policy sourcer_profiles_owner on sourcer_profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy sourcer_areas_read on sourcer_service_areas for select using (auth.uid() is not null);
create policy sourcer_areas_owner on sourcer_service_areas for all using (sourcer_id = auth.uid()) with check (sourcer_id = auth.uid());
create policy metrics_owner on worker_performance_metrics for select using (user_id = auth.uid());

create or replace function is_sourcing_party(p_request uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from sourcing_requests r where r.id = p_request and (r.client_id = auth.uid() or r.sourcer_id = auth.uid()
     or exists (select 1 from sourcing_offers o where o.request_id = r.id and o.sourcer_id = auth.uid() and o.status in ('offered','accepted'))))
$$;
create policy sourcing_requests_party on sourcing_requests for select using (is_sourcing_party(id));
create policy sourcing_items_party on sourcing_items for select using (is_sourcing_party(request_id));
create policy sourcing_offers_party on sourcing_offers for select using (sourcer_id = auth.uid() or exists (select 1 from sourcing_requests r where r.id = request_id and r.client_id = auth.uid()));
create policy sourcing_events_party on sourcing_events for select using (is_sourcing_party(request_id));
create policy sourcing_quotes_party on sourcing_quotes for select using (is_sourcing_party(request_id));
create policy sourcing_quote_responses_party on sourcing_quote_responses for select using (exists (select 1 from sourcing_quotes q where q.id = quote_id and is_sourcing_party(q.request_id)));
create policy sourcing_verifications_party on sourcing_verifications for select using (is_sourcing_party(request_id));
create policy external_sellers_owner on external_sellers for select using (created_by = auth.uid());
create policy external_purchase_party on external_purchase_records for select using (is_sourcing_party(request_id));
create policy external_evidence_party on external_purchase_evidence for select using (exists (select 1 from external_purchase_records p where p.id = record_id and is_sourcing_party(p.request_id)));
create policy call_sessions_party on call_sessions for select using (created_by = auth.uid() or exists (select 1 from call_participants c where c.call_id = id and c.user_id = auth.uid()));
create policy call_participants_self on call_participants for select using (user_id = auth.uid());
create policy attachments_member on message_attachments for select using (exists (select 1 from messages m join conversation_participants cp on cp.conversation_id = m.conversation_id where m.id = message_id and cp.user_id = auth.uid()));
-- dispatch_scores, sourcer_dispatch_weight_configs: no policies = service role / admin functions only.
