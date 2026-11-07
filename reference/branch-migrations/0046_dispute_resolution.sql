-- 0046: formal dispute resolution. Case record + evidence + information requests + mediator-controlled chat restriction +
-- versioned resolution proposals that every required party must accept + execution tasks that finance staff approve.
-- Principles enforced here: history is append-only (hash-chained), nobody's silence counts as consent, a rejected proposal never moves
-- money, and no staff role can both decide and pay.

create sequence if not exists dispute_seq;

create table if not exists dispute_settings (
  id boolean primary key default true check (id),
  auto_escalate_on_reject boolean not null default true,
  proposal_response_hours int not null default 72 check (proposal_response_hours between 1 and 720),
  info_request_hours int not null default 48 check (info_request_hours between 1 and 720),
  restriction_review_hours int not null default 48 check (restriction_review_hours between 1 and 720),
  high_value_minor bigint not null default 5000000 check (high_value_minor > 0)   -- execution at or above this needs a second finance approver
);
insert into dispute_settings default values on conflict do nothing;
alter table dispute_settings enable row level security;
create policy dispute_settings_read on dispute_settings for select using (auth.uid() is not null);

create table if not exists disputes (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('TES-D-' || lpad(nextval('dispute_seq')::text, 6, '0')),
  subject_type text not null check (subject_type in ('order','sourcing_request')),
  subject_id uuid not null,
  opened_by uuid not null references profiles(id),
  category text not null check (category in ('not_delivered','not_as_described','damaged_or_short','quality','payment','price_or_fee','sourcing_conduct','transporter_conduct','communication','suspected_fraud','other')),
  description text not null check (char_length(trim(description)) between 10 and 4000),
  requested_outcome text not null check (char_length(trim(requested_outcome)) between 3 and 1000),
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  urgency text not null default 'normal' check (urgency in ('normal','high')),
  safety_or_fraud_concern boolean not null default false,
  hold_applied boolean not null default false,
  status text not null default 'opened' check (status in ('opened','investigating','proposal_out','accepted','executing','escalated','jury_voting','decided','appealed','resolved','withdrawn','closed')),
  mediator_id uuid references profiles(id),
  ticket_id uuid references support_tickets(id),
  outcome_kind text check (outcome_kind in ('mediated','jury','external','no_action')),
  resolution_summary text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists disputes_one_open_per_subject on disputes(subject_type, subject_id) where status not in ('resolved','withdrawn','closed');
create index if not exists disputes_status_idx on disputes(status, created_at);
create index if not exists disputes_mediator_idx on disputes(mediator_id, status);

create table if not exists dispute_participants (
  dispute_id uuid not null references disputes(id) on delete cascade,
  user_id uuid not null references profiles(id),
  party_role text not null,
  primary key (dispute_id, user_id)
);
create index if not exists dispute_participants_user_idx on dispute_participants(user_id);

-- History: append-only and hash-chained, so a missing or edited row is detectable.
create table if not exists dispute_events (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  seq bigint not null,
  actor_id uuid references profiles(id),
  kind text not null,
  detail jsonb not null default '{}',
  prev_hash text,
  hash text not null,
  created_at timestamptz not null default now(),
  unique (dispute_id, seq)
);
create or replace function dispute_events_chain() returns trigger language plpgsql as $$
declare v_prev text; v_seq bigint;
begin
  perform pg_advisory_xact_lock(hashtext('dispute_events:' || new.dispute_id::text));
  select hash, seq into v_prev, v_seq from dispute_events where dispute_id = new.dispute_id order by seq desc limit 1;
  new.seq := coalesce(v_seq, 0) + 1;
  new.prev_hash := v_prev;
  new.created_at := coalesce(new.created_at, now());
  new.hash := encode(sha256(convert_to(coalesce(v_prev, '') || '|' || new.dispute_id::text || '|' || new.seq::text || '|' || new.kind || '|' || coalesce(new.actor_id::text, '') || '|' || new.detail::text || '|' || new.created_at::text, 'UTF8')), 'hex');
  return new;
end $$;
create trigger dispute_events_chain_trg before insert on dispute_events for each row execute function dispute_events_chain();
create trigger dispute_events_append_only before update or delete on dispute_events for each row execute function block_ledger_mutation();

-- Evidence: what each thing IS is recorded and cannot be changed afterwards.
create table if not exists dispute_evidence (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  kind text not null check (kind in ('original','statement','provider','mediator_note')),
  author_id uuid references profiles(id),
  body text not null default '' check (char_length(body) <= 4000),
  attachments jsonb not null default '[]',
  source_ref text,
  created_at timestamptz not null default now()
);
create index if not exists dispute_evidence_idx on dispute_evidence(dispute_id, created_at);
create trigger dispute_evidence_append_only before update or delete on dispute_evidence for each row execute function block_ledger_mutation();

-- The curated bundle a jury (or external reviewer) may see. Chosen by the mediator; never "everything".
create table if not exists dispute_bundle_items (
  dispute_id uuid not null references disputes(id) on delete cascade,
  evidence_id uuid not null references dispute_evidence(id),
  added_by uuid not null references profiles(id),
  added_at timestamptz not null default now(),
  primary key (dispute_id, evidence_id)
);

create table if not exists dispute_info_requests (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  asked_of uuid not null references profiles(id),
  kind text not null check (kind in ('statement','evidence','clarification')),
  question text not null check (char_length(trim(question)) >= 3),
  due_at timestamptz not null,
  status text not null default 'open' check (status in ('open','answered','overdue','waived')),
  answered_evidence_id uuid references dispute_evidence(id),
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists dispute_info_requests_idx on dispute_info_requests(dispute_id, status);

-- Controlled discussion channel: stays open when the ordinary chat is restricted.
create table if not exists dispute_messages (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  author_id uuid not null references profiles(id),
  author_kind text not null check (author_kind in ('party','mediator')),
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists dispute_messages_idx on dispute_messages(dispute_id, created_at);
create trigger dispute_messages_append_only before update or delete on dispute_messages for each row execute function block_ledger_mutation();

create table if not exists dispute_chat_restrictions (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  scope_type text not null check (scope_type in ('conversation','sourcing_request')),
  scope_id uuid not null,
  reason text not null check (char_length(trim(reason)) >= 10),
  status text not null default 'active' check (status in ('active','lifted')),
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  review_due_at timestamptz not null,
  lifted_by uuid references profiles(id),
  lifted_at timestamptz,
  lift_note text
);
create unique index if not exists dispute_chat_restrictions_one_active on dispute_chat_restrictions(scope_type, scope_id) where status = 'active';

-- ---- Resolution proposals -------------------------------------------------------------------------------------------
create table if not exists dispute_proposals (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  version int not null,
  status text not null default 'draft' check (status in ('draft','published','accepted','rejected','superseded','withdrawn','expired','executed')),
  summary text not null default '',
  established_facts jsonb not null default '[]',
  evidence_considered uuid[] not null default '{}',
  findings text not null default '',
  policy_refs text[] not null default '{}',
  outcome_kind text not null default 'no_financial_action' check (outcome_kind in ('release_to_seller','refund_buyer','split','no_financial_action')),
  seller_bps int check (seller_bps between 0 and 10000),
  fee_allocation text,
  required_actions jsonb not null default '[]',      -- [{party, action, due}] handover / return / other non-money steps
  implementation_note text not null default '',
  required_parties uuid[] not null default '{}',
  response_deadline timestamptz,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (dispute_id, version),
  check (outcome_kind <> 'split' or seller_bps is not null),
  check (outcome_kind <> 'release_to_seller' or seller_bps = 10000),
  check (outcome_kind <> 'refund_buyer' or seller_bps = 0)
);
-- Once published, the terms are frozen; only the status may move on. A material change is a NEW version.
create or replace function dispute_proposals_freeze() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'A published proposal can''t be deleted.' using errcode = 'restrict_violation'; end if;
    return old;
  end if;
  if old.status <> 'draft' and (new.summary, new.established_facts, new.evidence_considered, new.findings, new.policy_refs, new.outcome_kind, new.seller_bps, new.fee_allocation, new.required_actions, new.implementation_note, new.required_parties, new.response_deadline, new.version)
     is distinct from (old.summary, old.established_facts, old.evidence_considered, old.findings, old.policy_refs, old.outcome_kind, old.seller_bps, old.fee_allocation, old.required_actions, old.implementation_note, old.required_parties, old.response_deadline, old.version) then
    raise exception 'A published proposal can''t be edited. Publish a new version instead.' using errcode = 'restrict_violation';
  end if;
  return new;
end $$;
create trigger dispute_proposals_freeze_trg before update or delete on dispute_proposals for each row execute function dispute_proposals_freeze();

create table if not exists dispute_proposal_responses (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references dispute_proposals(id) on delete cascade,
  user_id uuid not null references profiles(id),
  decision text not null check (decision in ('accept','reject')),
  reason text,
  created_at timestamptz not null default now(),
  unique (proposal_id, user_id),
  check (decision <> 'reject' or char_length(trim(coalesce(reason, ''))) >= 5)
);
create trigger dispute_proposal_responses_append_only before update or delete on dispute_proposal_responses for each row execute function block_ledger_mutation();

-- ---- Execution -----------------------------------------------------------------------------------------------------
create table if not exists dispute_execution_tasks (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  source_type text not null check (source_type in ('proposal','jury_decision')),
  source_id uuid not null,
  kind text not null check (kind in ('settlement','manual_action')),
  instruction jsonb not null,
  amount_minor bigint not null default 0 check (amount_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending_approval' check (status in ('pending_approval','approved','executing','succeeded','failed','cancelled')),
  needs_second_approval boolean not null default false,
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  second_approved_by uuid references profiles(id),
  second_approved_at timestamptz,
  executed_at timestamptz,
  failure_reason text,
  provider_ref text,
  not_before timestamptz,                     -- e.g. the end of an appeal window
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (second_approved_by is null or second_approved_by <> approved_by)
);
create index if not exists dispute_tasks_idx on dispute_execution_tasks(status, created_at);

-- ---- Access ------------------------------------------------------------------------------------------------------------
create or replace function _dispute_party(p_dispute uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = auth.uid())
$$;
create or replace function _dispute_staff(p_dispute uuid) returns boolean language sql stable security definer set search_path = public as $$
  select staff_has_role('dispute_mediator') or staff_has_role('finance_operator') or staff_has_role('jury_coordinator') or staff_has_role('support_lead')
$$;
revoke all on function _dispute_party(uuid) from public, anon; revoke all on function _dispute_staff(uuid) from public, anon;
grant execute on function _dispute_party(uuid) to authenticated; grant execute on function _dispute_staff(uuid) to authenticated;

alter table disputes enable row level security;
alter table dispute_participants enable row level security;
alter table dispute_events enable row level security;
alter table dispute_evidence enable row level security;
alter table dispute_bundle_items enable row level security;
alter table dispute_info_requests enable row level security;
alter table dispute_messages enable row level security;
alter table dispute_chat_restrictions enable row level security;
alter table dispute_proposals enable row level security;
alter table dispute_proposal_responses enable row level security;
alter table dispute_execution_tasks enable row level security;

-- Table-level reads exist so realtime works and the person's own cases list is cheap; the full case view goes through dispute_case().
create policy disputes_party on disputes for select using (_dispute_party(id));
create policy disputes_staff on disputes for select using (_dispute_staff(id));
create policy dispute_participants_party on dispute_participants for select using (_dispute_party(dispute_id));
create policy dispute_participants_staff on dispute_participants for select using (_dispute_staff(dispute_id));
create policy dispute_messages_party on dispute_messages for select using (_dispute_party(dispute_id));
create policy dispute_messages_staff on dispute_messages for select using (staff_has_role('dispute_mediator'));
create policy dispute_restrictions_party on dispute_chat_restrictions for select using (_dispute_party(dispute_id));
create policy dispute_restrictions_staff on dispute_chat_restrictions for select using (_dispute_staff(dispute_id));
create policy dispute_info_requests_party on dispute_info_requests for select using (_dispute_party(dispute_id));
create policy dispute_info_requests_staff on dispute_info_requests for select using (staff_has_role('dispute_mediator'));
create policy dispute_evidence_party on dispute_evidence for select using (_dispute_party(dispute_id) and kind <> 'mediator_note');
create policy dispute_evidence_staff on dispute_evidence for select using (staff_has_role('dispute_mediator'));
create policy dispute_events_party on dispute_events for select using (_dispute_party(dispute_id) and kind not like 'internal%');
create policy dispute_events_staff on dispute_events for select using (_dispute_staff(dispute_id));
create policy dispute_proposals_party on dispute_proposals for select using (_dispute_party(dispute_id) and status <> 'draft');
create policy dispute_proposals_staff on dispute_proposals for select using (staff_has_role('dispute_mediator'));
create policy dispute_responses_party on dispute_proposal_responses for select using (exists (select 1 from dispute_proposals p where p.id = proposal_id and _dispute_party(p.dispute_id)));
create policy dispute_responses_staff on dispute_proposal_responses for select using (staff_has_role('dispute_mediator') or staff_has_role('finance_operator'));
create policy dispute_tasks_staff on dispute_execution_tasks for select using (staff_has_role('dispute_mediator') or staff_has_role('finance_operator'));
create policy dispute_tasks_party on dispute_execution_tasks for select using (_dispute_party(dispute_id));
-- dispute_bundle_items: no direct reads; dispute_case()/jury functions return it.

-- ---- Rules -------------------------------------------------------------------------------------------------------------
create or replace function dispute_transition_allowed(p_from text, p_to text) returns boolean language sql immutable as $$
  select (p_from, p_to) in (
    ('opened','investigating'),('opened','withdrawn'),
    ('investigating','proposal_out'),('investigating','escalated'),('investigating','withdrawn'),
    ('proposal_out','accepted'),('proposal_out','investigating'),('proposal_out','escalated'),
    ('accepted','executing'),('accepted','resolved'),
    ('executing','resolved'),
    ('escalated','jury_voting'),('escalated','investigating'),
    ('jury_voting','decided'),('jury_voting','escalated'),
    ('decided','executing'),('decided','appealed'),('decided','resolved'),('decided','investigating'),
    ('appealed','jury_voting'),('appealed','decided'),
    ('resolved','closed'),('withdrawn','closed'))
$$;

create or replace function _dispute_log(p_dispute uuid, p_kind text, p_detail jsonb default '{}') returns void language plpgsql security definer set search_path = public as $$
begin
  insert into dispute_events (dispute_id, actor_id, kind, detail) values (p_dispute, auth.uid(), p_kind, coalesce(p_detail, '{}'));
end $$;
revoke all on function _dispute_log(uuid, text, jsonb) from public, anon, authenticated;

create or replace function _dispute_set_status(p_dispute uuid, p_to text) returns void language plpgsql security definer set search_path = public as $$
declare v_from text;
begin
  select status into v_from from disputes where id = p_dispute for update;
  if not dispute_transition_allowed(v_from, p_to) then raise exception 'A dispute that is % can''t move to %.', v_from, p_to using errcode = 'check_violation'; end if;
  update disputes set status = p_to, updated_at = now(),
    resolved_at = case when p_to = 'resolved' then now() else resolved_at end where id = p_dispute;
  perform _dispute_log(p_dispute, 'status', jsonb_build_object('from', v_from, 'to', p_to));
end $$;
revoke all on function _dispute_set_status(uuid, text) from public, anon, authenticated;

create or replace function _dispute_notify_parties(p_dispute uuid, p_event text, p_title text, p_body text, p_except uuid default null) returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select user_id from dispute_participants where dispute_id = p_dispute and user_id is distinct from p_except loop
    perform _notify(r.user_id, p_event, p_title, p_body);
  end loop;
end $$;
revoke all on function _dispute_notify_parties(uuid, text, text, text, uuid) from public, anon, authenticated;

-- ---- Open --------------------------------------------------------------------------------------------------------------
-- Internal creator (also used by the open-dispute Edge Function, which also places the order on hold).
create or replace function _dispute_create(p_user uuid, p_subject_type text, p_subject_id uuid, p_category text, p_description text, p_requested text,
  p_amount bigint, p_currency text, p_urgency text, p_concern boolean, p_evidence jsonb, p_hold boolean, p_ticket uuid default null)
returns disputes language plpgsql security definer set search_path = public as $$
declare v_d disputes; r record;
begin
  if not is_transaction_party(p_subject_type, p_subject_id, p_user) then raise exception 'You can only open a dispute on a transaction you take part in.' using errcode = 'insufficient_privilege'; end if;
  if exists (select 1 from disputes where subject_type = p_subject_type and subject_id = p_subject_id and status not in ('resolved','withdrawn','closed')) then
    raise exception 'There is already an open dispute on this transaction.' using errcode = 'unique_violation';
  end if;
  insert into disputes (subject_type, subject_id, opened_by, category, description, requested_outcome, amount_minor, currency, urgency, safety_or_fraud_concern, hold_applied, ticket_id)
  values (p_subject_type, p_subject_id, p_user, p_category, p_description, p_requested, p_amount, p_currency, coalesce(p_urgency, 'normal'), coalesce(p_concern, false), coalesce(p_hold, false), p_ticket)
  returning * into v_d;
  insert into dispute_participants (dispute_id, user_id, party_role) select v_d.id, t.user_id, t.party_role from transaction_party_list(p_subject_type, p_subject_id) t on conflict do nothing;
  insert into dispute_evidence (dispute_id, kind, author_id, body, attachments) values (v_d.id, 'statement', p_user, p_description, coalesce(p_evidence, '[]'));
  insert into dispute_events (dispute_id, actor_id, kind, detail) values (v_d.id, p_user, 'opened', jsonb_build_object('category', p_category, 'hold', coalesce(p_hold, false), 'concern', coalesce(p_concern, false)));
  for r in select user_id from dispute_participants where dispute_id = v_d.id and user_id <> p_user loop
    perform _notify(r.user_id, 'dispute_opened', 'A dispute was opened (' || v_d.ref || ')', 'A dispute was opened on a transaction you take part in. You can read it and respond in your Disputes page.');
  end loop;
  return v_d;
end $$;
revoke all on function _dispute_create(uuid, text, uuid, text, text, text, bigint, text, text, boolean, jsonb, boolean, uuid) from public, anon, authenticated;

create or replace function dispute_open(p_subject_type text, p_subject_id uuid, p_category text, p_description text, p_requested text,
  p_amount bigint default null, p_currency text default null, p_urgency text default 'normal', p_concern boolean default false, p_evidence jsonb default '[]')
returns disputes language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  -- This path records the case without changing the transaction's state. A buyer's order dispute that must hold the funds goes through
  -- the open-dispute function, which also moves the order to DISPUTED; a mediator can apply a hold later.
  return _dispute_create(auth.uid(), p_subject_type, p_subject_id, p_category, p_description, p_requested, p_amount, p_currency, p_urgency, p_concern, p_evidence, false);
end $$;
grant execute on function dispute_open(text, uuid, text, text, text, bigint, text, text, boolean, jsonb) to authenticated;

-- ---- Mediator -----------------------------------------------------------------------------------------------------------
create or replace function dispute_assign(p_dispute uuid, p_mediator uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_d disputes;
begin
  perform assert_staff(array['dispute_mediator','support_lead']);
  select * into v_d from disputes where id = p_dispute for update;
  if not found then raise exception 'Dispute not found.'; end if;
  if p_mediator is distinct from auth.uid() and not staff_has_role('support_lead') then raise exception 'Only a support lead can assign a dispute to someone else.' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from staff_members where user_id = p_mediator and active and 'dispute_mediator' = any(roles)) then raise exception 'That person is not a dispute mediator.'; end if;
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_mediator) then raise exception 'A mediator can''t handle a dispute they take part in.' using errcode = 'check_violation'; end if;
  update disputes set mediator_id = p_mediator, updated_at = now() where id = p_dispute;
  if v_d.status = 'opened' then perform _dispute_set_status(p_dispute, 'investigating'); end if;
  perform _dispute_log(p_dispute, 'assigned', jsonb_build_object('mediator', p_mediator));
  perform _dispute_notify_parties(p_dispute, 'dispute_assigned', 'A mediator was assigned (' || v_d.ref || ')', 'A TES mediator is now reviewing your dispute.');
end $$;
grant execute on function dispute_assign(uuid, uuid) to authenticated;

create or replace function _assert_mediator(p_dispute uuid) returns disputes language plpgsql stable security definer set search_path = public as $$
declare v_d disputes;
begin
  perform assert_staff(array['dispute_mediator']);
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  if v_d.mediator_id is distinct from auth.uid() then raise exception 'Only the assigned mediator can do this.' using errcode = 'insufficient_privilege'; end if;
  return v_d;
end $$;
revoke all on function _assert_mediator(uuid) from public, anon, authenticated;

create or replace function dispute_request_info(p_dispute uuid, p_asked_of uuid, p_kind text, p_question text, p_hours int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_id uuid; v_hours int;
begin
  v_d := _assert_mediator(p_dispute);
  if v_d.status in ('resolved','closed','withdrawn') then raise exception 'This dispute is finished.'; end if;
  if not exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_asked_of) then raise exception 'That person is not part of this dispute.'; end if;
  select coalesce(p_hours, info_request_hours) into v_hours from dispute_settings;
  insert into dispute_info_requests (dispute_id, asked_of, kind, question, due_at, created_by) values (p_dispute, p_asked_of, p_kind, p_question, now() + make_interval(hours => v_hours), auth.uid()) returning id into v_id;
  perform _dispute_log(p_dispute, 'info_requested', jsonb_build_object('asked_of', p_asked_of, 'kind', p_kind, 'request', v_id));
  perform _notify(p_asked_of, 'dispute_info_request', 'The mediator needs information (' || v_d.ref || ')', p_question);
  return v_id;
end $$;
grant execute on function dispute_request_info(uuid, uuid, text, text, int) to authenticated;

-- Parties answer or add evidence; the mediator can add notes. Everything is stored under its true kind.
create or replace function dispute_add_evidence(p_dispute uuid, p_body text, p_attachments jsonb default '[]', p_info_request uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_id uuid; v_kind text; v_party boolean;
begin
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  v_party := _dispute_party(p_dispute);
  if not v_party and not (staff_has_role('dispute_mediator') and v_d.mediator_id = auth.uid()) then raise exception 'You''re not part of this dispute.' using errcode = 'insufficient_privilege'; end if;
  if v_d.status in ('resolved','closed','withdrawn') then raise exception 'This dispute is finished; evidence can no longer be added.' using errcode = 'check_violation'; end if;
  if coalesce(trim(p_body), '') = '' and jsonb_array_length(coalesce(p_attachments, '[]')) = 0 then raise exception 'Add a statement or an attachment.'; end if;
  v_kind := case when v_party then case when jsonb_array_length(coalesce(p_attachments, '[]')) > 0 and coalesce(trim(p_body), '') = '' then 'original' else 'statement' end else 'mediator_note' end;
  insert into dispute_evidence (dispute_id, kind, author_id, body, attachments) values (p_dispute, v_kind, auth.uid(), coalesce(p_body, ''), coalesce(p_attachments, '[]')) returning id into v_id;
  if p_info_request is not null then
    update dispute_info_requests set status = 'answered', answered_evidence_id = v_id where id = p_info_request and dispute_id = p_dispute and asked_of = auth.uid() and status in ('open','overdue');
  end if;
  perform _dispute_log(p_dispute, case when v_kind = 'mediator_note' then 'internal_note' else 'evidence_added' end, jsonb_build_object('evidence', v_id, 'kind', v_kind));
  return v_id;
end $$;
grant execute on function dispute_add_evidence(uuid, text, jsonb, uuid) to authenticated;

create or replace function dispute_post_message(p_dispute uuid, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_id uuid; v_kind text;
begin
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  if _dispute_party(p_dispute) then v_kind := 'party';
  elsif staff_has_role('dispute_mediator') and v_d.mediator_id = auth.uid() then v_kind := 'mediator';
  else raise exception 'You''re not part of this dispute.' using errcode = 'insufficient_privilege'; end if;
  if v_d.status in ('resolved','closed','withdrawn') then raise exception 'This dispute is finished.' using errcode = 'check_violation'; end if;
  insert into dispute_messages (dispute_id, author_id, author_kind, body) values (p_dispute, auth.uid(), v_kind, p_body) returning id into v_id;
  if v_kind = 'mediator' then perform _dispute_notify_parties(p_dispute, 'dispute_message', 'New message from your mediator (' || v_d.ref || ')', left(p_body, 140)); end if;
  return v_id;
end $$;
grant execute on function dispute_post_message(uuid, text) to authenticated;

create or replace function dispute_add_to_bundle(p_dispute uuid, p_evidence uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _assert_mediator(p_dispute);
  if not exists (select 1 from dispute_evidence where id = p_evidence and dispute_id = p_dispute and kind <> 'mediator_note') then raise exception 'Only party statements, original evidence and provider records can go into the jury bundle.'; end if;
  insert into dispute_bundle_items (dispute_id, evidence_id, added_by) values (p_dispute, p_evidence, auth.uid()) on conflict do nothing;
  perform _dispute_log(p_dispute, 'bundle_item_added', jsonb_build_object('evidence', p_evidence));
end $$;
grant execute on function dispute_add_to_bundle(uuid, uuid) to authenticated;

-- ---- Chat review and restriction ----------------------------------------------------------------------------------------
-- Read-only: the mediator sees the relevant conversation as it was written. Every call is logged, with the reason.
create or replace function dispute_review_chat(p_dispute uuid, p_purpose text, p_export boolean default false)
returns table (message_id uuid, sender_id uuid, sender_name text, body text, created_at timestamptz, channel text)
language plpgsql security definer set search_path = public as $$
declare v_d disputes;
begin
  v_d := _assert_mediator(p_dispute);
  if coalesce(trim(p_purpose), '') = '' or char_length(trim(p_purpose)) < 3 then raise exception 'State why you need to read this conversation.'; end if;
  perform log_sensitive_access(case when p_export then 'export' else 'view_chat' end, v_d.subject_type, v_d.subject_id, p_dispute, p_purpose);
  perform _dispute_log(p_dispute, 'internal_chat_reviewed', jsonb_build_object('export', p_export));
  if v_d.subject_type = 'order' then
    return query select m.id, m.sender_user_id, pr.display_name, m.body, m.created_at, m.channel::text
      from messages m join conversations c on c.id = m.conversation_id left join profiles pr on pr.id = m.sender_user_id
     where c.order_id = v_d.subject_id order by m.created_at;
  else
    return query select m.id, m.sender_id, pr.display_name, m.body, m.created_at, 'in_app'::text
      from sourcing_messages m left join profiles pr on pr.id = m.sender_id where m.request_id = v_d.subject_id order by m.created_at;
  end if;
end $$;
grant execute on function dispute_review_chat(uuid, text, boolean) to authenticated;

create or replace function dispute_restrict_chat(p_dispute uuid, p_reason text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_scope uuid; v_type text; v_id uuid; v_hours int;
begin
  v_d := _assert_mediator(p_dispute);
  if char_length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Give a clear reason (at least 10 characters).'; end if;
  if v_d.subject_type = 'order' then
    select c.id into v_scope from conversations c where c.order_id = v_d.subject_id order by c.created_at limit 1; v_type := 'conversation';
    if v_scope is null then raise exception 'This transaction has no conversation to restrict.'; end if;
  else v_scope := v_d.subject_id; v_type := 'sourcing_request'; end if;
  select restriction_review_hours into v_hours from dispute_settings;
  insert into dispute_chat_restrictions (dispute_id, scope_type, scope_id, reason, created_by, review_due_at) values (p_dispute, v_type, v_scope, p_reason, auth.uid(), now() + make_interval(hours => v_hours)) returning id into v_id;
  perform _dispute_log(p_dispute, 'chat_restricted', jsonb_build_object('restriction', v_id, 'reason', p_reason));
  perform _dispute_notify_parties(p_dispute, 'dispute_chat_restricted', 'Chat paused on this transaction (' || v_d.ref || ')', 'Your mediator paused new messages in this transaction''s chat while the dispute is reviewed. Existing messages are kept. Reason: ' || p_reason || ' You can keep talking in the dispute discussion and you can still contact support.');
  return v_id;
end $$;
grant execute on function dispute_restrict_chat(uuid, text) to authenticated;

create or replace function dispute_lift_chat_restriction(p_restriction uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_r dispute_chat_restrictions; v_d disputes;
begin
  select * into v_r from dispute_chat_restrictions where id = p_restriction for update;
  if not found or v_r.status <> 'active' then raise exception 'No active restriction found.'; end if;
  -- The mediator or a support lead can lift it (a second pair of eyes).
  select * into v_d from disputes where id = v_r.dispute_id;
  if not (staff_has_role('support_lead') or (staff_has_role('dispute_mediator') and v_d.mediator_id = auth.uid())) then raise exception 'Only the mediator or a support lead can lift this.' using errcode = 'insufficient_privilege'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a note explaining why it is being lifted.'; end if;
  update dispute_chat_restrictions set status = 'lifted', lifted_by = auth.uid(), lifted_at = now(), lift_note = p_note where id = p_restriction;
  perform _dispute_log(v_r.dispute_id, 'chat_unlocked', jsonb_build_object('restriction', p_restriction, 'note', p_note));
  perform _dispute_notify_parties(v_r.dispute_id, 'dispute_chat_unlocked', 'Chat is open again (' || v_d.ref || ')', 'New messages are allowed again on this transaction.');
end $$;
grant execute on function dispute_lift_chat_restriction(uuid, text) to authenticated;

-- A restriction blocks new messages from the parties in that one conversation. Staff relays, system messages and old messages are untouched.
create or replace function enforce_dispute_chat_restriction() returns trigger language plpgsql security definer set search_path = public as $$
declare v_scope uuid; v_type text; v_sender uuid;
begin
  if tg_table_name = 'messages' then v_scope := new.conversation_id; v_type := 'conversation'; v_sender := new.sender_user_id;
  else v_scope := new.request_id; v_type := 'sourcing_request'; v_sender := new.sender_id; end if;
  if v_sender is null then return new; end if;
  if exists (select 1 from dispute_chat_restrictions r join disputes d on d.id = r.dispute_id
              where r.status = 'active' and r.scope_type = v_type and r.scope_id = v_scope and d.mediator_id is distinct from v_sender) then
    raise exception 'New messages are paused in this chat while a mediator reviews the dispute. You can use the dispute discussion or contact support.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists messages_dispute_restriction on messages;
create trigger messages_dispute_restriction before insert on messages for each row execute function enforce_dispute_chat_restriction();
drop trigger if exists sourcing_messages_dispute_restriction on sourcing_messages;
create trigger sourcing_messages_dispute_restriction before insert on sourcing_messages for each row execute function enforce_dispute_chat_restriction();

-- ---- Proposals -----------------------------------------------------------------------------------------------------------
create or replace function dispute_save_proposal(p_dispute uuid, p_summary text, p_facts jsonb, p_evidence uuid[], p_findings text, p_policy text[], p_outcome text, p_seller_bps int,
  p_fee_allocation text, p_actions jsonb, p_implementation text, p_required uuid[]) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_p dispute_proposals; v_ver int; v_id uuid;
begin
  v_d := _assert_mediator(p_dispute);
  if v_d.status not in ('investigating','proposal_out') then raise exception 'A proposal can only be drafted while the dispute is being investigated.' using errcode = 'check_violation'; end if;
  select * into v_p from dispute_proposals where dispute_id = p_dispute and status = 'draft' order by version desc limit 1;
  if found then
    update dispute_proposals set summary = p_summary, established_facts = coalesce(p_facts, '[]'), evidence_considered = coalesce(p_evidence, '{}'), findings = p_findings, policy_refs = coalesce(p_policy, '{}'),
      outcome_kind = p_outcome, seller_bps = p_seller_bps, fee_allocation = p_fee_allocation, required_actions = coalesce(p_actions, '[]'), implementation_note = p_implementation, required_parties = coalesce(p_required, '{}')
     where id = v_p.id returning id into v_id;
  else
    select coalesce(max(version), 0) + 1 into v_ver from dispute_proposals where dispute_id = p_dispute;
    insert into dispute_proposals (dispute_id, version, summary, established_facts, evidence_considered, findings, policy_refs, outcome_kind, seller_bps, fee_allocation, required_actions, implementation_note, required_parties, created_by)
    values (p_dispute, v_ver, p_summary, coalesce(p_facts, '[]'), coalesce(p_evidence, '{}'), p_findings, coalesce(p_policy, '{}'), p_outcome, p_seller_bps, p_fee_allocation, coalesce(p_actions, '[]'), p_implementation, coalesce(p_required, '{}'), auth.uid()) returning id into v_id;
  end if;
  return v_id;
end $$;
grant execute on function dispute_save_proposal(uuid, text, jsonb, uuid[], text, text[], text, int, text, jsonb, text, uuid[]) to authenticated;

create or replace function dispute_publish_proposal(p_proposal uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_p dispute_proposals; v_d disputes; v_hours int; v_u uuid;
begin
  select * into v_p from dispute_proposals where id = p_proposal for update;
  if not found then raise exception 'Proposal not found.'; end if;
  v_d := _assert_mediator(v_p.dispute_id);
  if v_p.status <> 'draft' then raise exception 'Only a draft can be published.'; end if;
  if char_length(trim(v_p.summary)) < 10 or char_length(trim(v_p.findings)) < 10 or char_length(trim(v_p.implementation_note)) < 5 then raise exception 'A proposal needs a summary, findings and an implementation note.'; end if;
  if cardinality(v_p.required_parties) = 0 then raise exception 'Choose which parties must respond.'; end if;
  foreach v_u in array v_p.required_parties loop
    if not exists (select 1 from dispute_participants where dispute_id = v_p.dispute_id and user_id = v_u) then raise exception 'A required party is not part of this dispute.'; end if;
  end loop;
  -- Anyone whose money or obligations are touched must be required.
  if v_p.outcome_kind <> 'no_financial_action' and not (select array_agg(user_id) @> array[(select opened_by from disputes where id = v_p.dispute_id)] from dispute_participants where dispute_id = v_p.dispute_id and user_id = any(v_p.required_parties)) then
    raise exception 'The person who opened the dispute must be a required party.';
  end if;
  select proposal_response_hours into v_hours from dispute_settings;
  -- A new published version replaces the previous one; earlier acceptances belong to the old version and no longer count.
  update dispute_proposals set status = 'superseded' where dispute_id = v_p.dispute_id and status = 'published';
  update dispute_proposals set status = 'published', published_at = now(), response_deadline = now() + make_interval(hours => v_hours) where id = p_proposal;
  if v_d.status = 'investigating' then perform _dispute_set_status(v_p.dispute_id, 'proposal_out'); end if;
  perform _dispute_log(v_p.dispute_id, 'proposal_published', jsonb_build_object('proposal', p_proposal, 'version', v_p.version));
  foreach v_u in array v_p.required_parties loop
    perform _notify(v_u, 'dispute_proposal', 'A resolution was proposed (' || v_d.ref || ')', 'Read the proposal and accept or reject it in your Disputes page.');
  end loop;
end $$;
grant execute on function dispute_publish_proposal(uuid) to authenticated;

create or replace function _dispute_create_tasks(p_dispute uuid, p_source_type text, p_source_id uuid, p_outcome text, p_seller_bps int, p_note text) returns int language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_s dispute_settings; v_amount bigint := 0; v_cur text; v_n int := 0; v_total numeric;
begin
  select * into v_d from disputes where id = p_dispute; select * into v_s from dispute_settings;
  if p_outcome in ('release_to_seller','refund_buyer','split') then
    if v_d.subject_type = 'order' then
      select round(o.total * 100)::bigint, o.currency into v_amount, v_cur from orders o where o.id = v_d.subject_id;
    else
      select coalesce(r.reserved_minor, 0), r.currency into v_amount, v_cur from sourcing_requests r where r.id = v_d.subject_id;
    end if;
    insert into dispute_execution_tasks (dispute_id, source_type, source_id, kind, instruction, amount_minor, currency, needs_second_approval, idempotency_key)
    values (p_dispute, p_source_type, p_source_id, 'settlement', jsonb_build_object('subject_type', v_d.subject_type, 'subject_id', v_d.subject_id, 'seller_bps', p_seller_bps, 'outcome', p_outcome, 'note', p_note),
            coalesce(v_amount, 0), v_cur, coalesce(v_amount, 0) >= v_s.high_value_minor, 'dispute-task:' || p_source_type || ':' || p_source_id::text || ':settlement') on conflict do nothing;
    v_n := v_n + 1;
  end if;
  return v_n;
end $$;
revoke all on function _dispute_create_tasks(uuid, text, uuid, text, int, text) from public, anon, authenticated;

-- Each required party answers once. Silence is never consent: nothing happens until every required party has explicitly accepted THIS version.
create or replace function dispute_respond(p_proposal uuid, p_decision text, p_reason text default null) returns text language plpgsql security definer set search_path = public as $$
declare v_p dispute_proposals; v_d disputes; v_s dispute_settings; v_accepts int; v_needed int; v_tasks int;
begin
  select * into v_p from dispute_proposals where id = p_proposal for update;
  if not found then raise exception 'Proposal not found.'; end if;
  select * into v_d from disputes where id = v_p.dispute_id for update; select * into v_s from dispute_settings;
  if v_p.status <> 'published' then raise exception 'This proposal is no longer open for responses.' using errcode = 'check_violation'; end if;
  if not (auth.uid() = any(v_p.required_parties)) then raise exception 'This proposal doesn''t need your response.' using errcode = 'insufficient_privilege'; end if;
  if v_p.response_deadline < now() then raise exception 'The response deadline has passed. Silence is not treated as agreement; the mediator will decide the next step.' using errcode = 'check_violation'; end if;
  if p_decision = 'reject' and char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Please say why you reject it.'; end if;
  insert into dispute_proposal_responses (proposal_id, user_id, decision, reason) values (p_proposal, auth.uid(), p_decision, p_reason);
  perform _dispute_log(v_p.dispute_id, 'proposal_response', jsonb_build_object('proposal', p_proposal, 'version', v_p.version, 'decision', p_decision));
  if p_decision = 'reject' then
    update dispute_proposals set status = 'rejected' where id = p_proposal;
    perform _dispute_log(v_p.dispute_id, 'proposal_rejected', jsonb_build_object('proposal', p_proposal, 'by', auth.uid()));
    -- A rejection never moves money. It either goes back to the mediator or on to adjudication, per setting.
    if v_s.auto_escalate_on_reject then perform _dispute_set_status(v_p.dispute_id, 'escalated');
    else perform _dispute_set_status(v_p.dispute_id, 'investigating'); end if;
    if v_d.mediator_id is not null then perform _notify(v_d.mediator_id, 'dispute_rejected', 'Proposal rejected (' || v_d.ref || ')', 'A required party rejected version ' || v_p.version || '.'); end if;
    return 'rejected';
  end if;
  select count(*) into v_accepts from dispute_proposal_responses where proposal_id = p_proposal and decision = 'accept' and user_id = any(v_p.required_parties);
  v_needed := cardinality(v_p.required_parties);
  if v_accepts = v_needed then
    update dispute_proposals set status = 'accepted' where id = p_proposal;
    perform _dispute_set_status(v_p.dispute_id, 'accepted');
    update disputes set outcome_kind = 'mediated' where id = v_p.dispute_id;
    perform _dispute_log(v_p.dispute_id, 'proposal_accepted', jsonb_build_object('proposal', p_proposal, 'version', v_p.version));
    v_tasks := _dispute_create_tasks(v_p.dispute_id, 'proposal', p_proposal, v_p.outcome_kind, v_p.seller_bps, v_p.implementation_note);
    if v_tasks > 0 then perform _dispute_set_status(v_p.dispute_id, 'executing'); else
      update disputes set resolution_summary = v_p.summary where id = v_p.dispute_id;
      perform _dispute_set_status(v_p.dispute_id, 'resolved');
    end if;
    perform _dispute_notify_parties(v_p.dispute_id, 'dispute_accepted', 'Everyone accepted the resolution (' || v_d.ref || ')', 'The agreed resolution is being carried out.');
    return 'accepted';
  end if;
  return 'waiting';
end $$;
grant execute on function dispute_respond(uuid, text, text) to authenticated;

-- Proposals whose deadline passed with missing answers are closed as expired (not accepted); the mediator decides what comes next.
create or replace function dispute_expire_proposals() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select p.id, p.dispute_id from dispute_proposals p where p.status = 'published' and p.response_deadline < now() loop
    update dispute_proposals set status = 'expired' where id = r.id;
    insert into dispute_events (dispute_id, kind, detail) values (r.dispute_id, 'proposal_expired', jsonb_build_object('proposal', r.id));
    if exists (select 1 from disputes where id = r.dispute_id and status = 'proposal_out') then perform _dispute_set_status(r.dispute_id, 'investigating'); end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function dispute_expire_proposals() from public, anon, authenticated;

create or replace function dispute_withdraw_proposal(p_proposal uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_p dispute_proposals;
begin
  select * into v_p from dispute_proposals where id = p_proposal for update;
  if not found then raise exception 'Proposal not found.'; end if;
  perform _assert_mediator(v_p.dispute_id);
  if v_p.status <> 'published' then raise exception 'Only an open proposal can be withdrawn.'; end if;
  update dispute_proposals set status = 'withdrawn' where id = p_proposal;
  perform _dispute_set_status(v_p.dispute_id, 'investigating');
  perform _dispute_log(v_p.dispute_id, 'proposal_withdrawn', jsonb_build_object('proposal', p_proposal, 'note', p_note));
end $$;
grant execute on function dispute_withdraw_proposal(uuid, text) to authenticated;

create or replace function dispute_escalate(p_dispute uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _assert_mediator(p_dispute);
  if char_length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Say why this needs adjudication.'; end if;
  update dispute_proposals set status = 'withdrawn' where dispute_id = p_dispute and status = 'published';
  perform _dispute_set_status(p_dispute, 'escalated');
  perform _dispute_log(p_dispute, 'escalated', jsonb_build_object('reason', p_reason));
  perform _dispute_notify_parties(p_dispute, 'dispute_escalated', 'Your dispute is going to adjudication', 'The mediation did not settle the dispute. You will see the next steps in your Disputes page.');
end $$;
grant execute on function dispute_escalate(uuid, text) to authenticated;

-- ---- Execution (separation of duties) --------------------------------------------------------------------------------------
-- A finance operator approves; the mediator who proposed and anyone who is a party can never approve. Large amounts need two different approvers.
create or replace function dispute_approve_task(p_task uuid, p_note text default null) returns text language plpgsql security definer set search_path = public as $$
declare t dispute_execution_tasks; d disputes;
begin
  perform assert_staff(array['finance_operator']);
  select * into t from dispute_execution_tasks where id = p_task for update;
  if not found then raise exception 'Task not found.'; end if;
  select * into d from disputes where id = t.dispute_id;
  if t.not_before is not null and t.not_before > now() then raise exception 'This can''t be approved until % (appeal window).', t.not_before using errcode = 'check_violation'; end if;
  if d.mediator_id = auth.uid() then raise exception 'The mediator on a case can''t approve its payments.' using errcode = 'insufficient_privilege'; end if;
  if exists (select 1 from dispute_participants where dispute_id = t.dispute_id and user_id = auth.uid()) then raise exception 'You can''t approve a payment on a dispute you take part in.' using errcode = 'insufficient_privilege'; end if;
  if t.status = 'pending_approval' and t.approved_by is null then
    update dispute_execution_tasks set approved_by = auth.uid(), approved_at = now(), status = case when needs_second_approval then 'pending_approval' else 'approved' end, updated_at = now() where id = p_task;
    perform _dispute_log(t.dispute_id, 'task_approved', jsonb_build_object('task', p_task, 'step', 1, 'note', p_note));
    return case when t.needs_second_approval then 'needs_second_approval' else 'approved' end;
  elsif t.status = 'pending_approval' and t.needs_second_approval and t.second_approved_by is null then
    if t.approved_by = auth.uid() then raise exception 'A second, different approver is required.' using errcode = 'insufficient_privilege'; end if;
    update dispute_execution_tasks set second_approved_by = auth.uid(), second_approved_at = now(), status = 'approved', updated_at = now() where id = p_task;
    perform _dispute_log(t.dispute_id, 'task_approved', jsonb_build_object('task', p_task, 'step', 2, 'note', p_note));
    return 'approved';
  end if;
  raise exception 'This task can''t be approved in its current state (%).', t.status using errcode = 'check_violation';
end $$;
grant execute on function dispute_approve_task(uuid, text) to authenticated;

-- Called only by the execute-dispute-task Edge Function (service role) around the real ledger/provider action.
create or replace function dispute_task_begin(p_task uuid) returns dispute_execution_tasks language plpgsql security definer set search_path = public as $$
declare t dispute_execution_tasks;
begin
  select * into t from dispute_execution_tasks where id = p_task for update;
  if not found then raise exception 'Task not found.'; end if;
  if t.status not in ('approved','failed') then raise exception 'Only an approved task can run (it is %).', t.status using errcode = 'check_violation'; end if;
  update dispute_execution_tasks set status = 'executing', updated_at = now() where id = p_task returning * into t;
  return t;
end $$;
create or replace function dispute_task_finish(p_task uuid, p_ok boolean, p_ref text, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare t dispute_execution_tasks; v_open int;
begin
  select * into t from dispute_execution_tasks where id = p_task for update;
  if not found or t.status <> 'executing' then raise exception 'Task is not running.'; end if;
  if p_ok then
    update dispute_execution_tasks set status = 'succeeded', executed_at = now(), provider_ref = p_ref, failure_reason = null, updated_at = now() where id = p_task;
    insert into dispute_events (dispute_id, kind, detail) values (t.dispute_id, 'task_succeeded', jsonb_build_object('task', p_task, 'ref', p_ref));
    select count(*) into v_open from dispute_execution_tasks where dispute_id = t.dispute_id and status <> 'succeeded' and status <> 'cancelled';
    if v_open = 0 then
      update dispute_proposals set status = 'executed' where id = t.source_id and t.source_type = 'proposal';
      update disputes set status = 'resolved', resolved_at = now(), updated_at = now() where id = t.dispute_id and status in ('executing','decided','accepted');
      insert into dispute_events (dispute_id, kind, detail) values (t.dispute_id, 'status', jsonb_build_object('to', 'resolved'));
      perform _dispute_notify_parties(t.dispute_id, 'dispute_resolved', 'Your dispute is resolved', 'The agreed outcome has been carried out.');
    end if;
  else
    -- A refusal or error from the ledger/provider is recorded as a failure and escalated; it is never shown as done.
    update dispute_execution_tasks set status = 'failed', failure_reason = left(coalesce(p_reason, 'Unknown failure'), 500), updated_at = now() where id = p_task;
    insert into dispute_events (dispute_id, kind, detail) values (t.dispute_id, 'task_failed', jsonb_build_object('task', p_task, 'reason', left(coalesce(p_reason, ''), 500)));
  end if;
end $$;
revoke all on function dispute_task_begin(uuid) from public, anon, authenticated;
revoke all on function dispute_task_finish(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function dispute_task_begin(uuid) to service_role;
grant execute on function dispute_task_finish(uuid, boolean, text, text) to service_role;

-- Manual (non-money) actions are confirmed by the mediator once the parties have done them.
create or replace function dispute_confirm_manual_close(p_dispute uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_d disputes;
begin
  v_d := _assert_mediator(p_dispute);
  if v_d.status not in ('executing','accepted','decided') then raise exception 'Nothing is waiting to be confirmed.'; end if;
  if exists (select 1 from dispute_execution_tasks where dispute_id = p_dispute and status not in ('succeeded','cancelled')) then raise exception 'Payment tasks are still open.' using errcode = 'check_violation'; end if;
  update disputes set resolution_summary = p_note where id = p_dispute;
  if v_d.status = 'accepted' then perform _dispute_set_status(p_dispute, 'resolved');
  elsif v_d.status in ('executing','decided') then perform _dispute_set_status(p_dispute, 'resolved'); end if;
end $$;
grant execute on function dispute_confirm_manual_close(uuid, text) to authenticated;

-- ---- Reads --------------------------------------------------------------------------------------------------------------
create or replace function dispute_list_mine() returns table (id uuid, ref text, subject_type text, subject_id uuid, category text, status text, created_at timestamptz, updated_at timestamptz, party_role text, needs_my_response boolean)
language sql stable security definer set search_path = public as $$
  select d.id, d.ref, d.subject_type, d.subject_id, d.category, d.status, d.created_at, d.updated_at, p.party_role,
    (exists (select 1 from dispute_proposals pr where pr.dispute_id = d.id and pr.status = 'published' and auth.uid() = any(pr.required_parties) and not exists (select 1 from dispute_proposal_responses r where r.proposal_id = pr.id and r.user_id = auth.uid()))
     or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.asked_of = auth.uid() and i.status in ('open','overdue')))
  from disputes d join dispute_participants p on p.dispute_id = d.id and p.user_id = auth.uid() order by d.updated_at desc
$$;
grant execute on function dispute_list_mine() to authenticated;

create or replace function dispute_list_queue(p_view text default 'investigating', p_limit int default 50, p_offset int default 0)
returns table (id uuid, ref text, subject_type text, category text, status text, urgency text, safety_or_fraud_concern boolean, amount_minor bigint, currency text, mediator_id uuid, mediator_name text, created_at timestamptz, updated_at timestamptz, overdue boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['dispute_mediator','support_lead','finance_operator','jury_coordinator']);
  return query
   select d.id, d.ref, d.subject_type, d.category, d.status, d.urgency, d.safety_or_fraud_concern, d.amount_minor, d.currency, d.mediator_id, m.display_name, d.created_at, d.updated_at,
     (d.status in ('opened','investigating') and d.created_at < now() - interval '3 days')
       or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.status = 'open' and i.due_at < now())
       or exists (select 1 from dispute_proposals p where p.dispute_id = d.id and p.status = 'published' and p.response_deadline < now())
   from disputes d left join profiles m on m.id = d.mediator_id
   where case p_view
     when 'unassigned' then d.mediator_id is null and d.status = 'opened'
     when 'investigating' then d.status in ('opened','investigating')
     when 'awaiting_responses' then d.status = 'proposal_out' or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.status = 'open')
     when 'proposals' then d.status = 'proposal_out'
     when 'rejected' then d.status = 'escalated' or exists (select 1 from dispute_proposals p where p.dispute_id = d.id and p.status = 'rejected' and d.status not in ('resolved','closed'))
     when 'jury' then d.status in ('escalated','jury_voting','decided','appealed')
     when 'awaiting_execution' then d.status in ('accepted','executing','decided')
     when 'closed' then d.status in ('resolved','withdrawn','closed')
     when 'overdue' then (d.status in ('opened','investigating') and d.created_at < now() - interval '3 days') or exists (select 1 from dispute_info_requests i where i.dispute_id = d.id and i.status = 'open' and i.due_at < now()) or exists (select 1 from dispute_proposals p where p.dispute_id = d.id and p.status = 'published' and p.response_deadline < now())
     when 'high_risk' then (d.safety_or_fraud_concern or d.category = 'suspected_fraud' or d.urgency = 'high') and d.status not in ('resolved','withdrawn','closed')
     else true end
   order by d.safety_or_fraud_concern desc, d.urgency desc, d.created_at
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
grant execute on function dispute_list_queue(text, int, int) to authenticated;

-- One door for everything a case contains, trimmed to who is asking.
create or replace function dispute_case(p_dispute uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_party boolean; v_mediator boolean; v_staff boolean; v_ext boolean := false; r jsonb;
begin
  select * into v_d from disputes where id = p_dispute;
  if not found then raise exception 'Dispute not found.'; end if;
  v_party := _dispute_party(p_dispute);
  v_mediator := staff_has_role('dispute_mediator');
  v_staff := v_mediator or staff_has_role('finance_operator') or staff_has_role('jury_coordinator') or staff_has_role('support_lead');
  if to_regclass('public.dispute_external_reviewers') is not null then
    execute 'select exists (select 1 from dispute_external_reviewers where dispute_id = $1 and user_id = $2 and revoked_at is null and access_expires_at > now() and all_parties_consented)' into v_ext using p_dispute, auth.uid();
  end if;
  if not (v_party or v_staff or v_ext) then raise exception 'You don''t have access to this dispute.' using errcode = 'insufficient_privilege'; end if;
  if v_staff and not v_party then perform log_sensitive_access('view_case_bundle', v_d.subject_type, v_d.subject_id, p_dispute, 'Case review'); end if;
  select jsonb_build_object(
    'dispute', to_jsonb(v_d),
    'participants', (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'party_role', p.party_role, 'name', case when v_party or v_mediator then pr.display_name else null end)), '[]') from dispute_participants p join profiles pr on pr.id = p.user_id where p.dispute_id = p_dispute),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('seq', e.seq, 'kind', e.kind, 'detail', e.detail, 'actor_id', e.actor_id, 'created_at', e.created_at) order by e.seq), '[]') from dispute_events e where e.dispute_id = p_dispute and (v_staff or e.kind not like 'internal%')),
    'evidence', (select coalesce(jsonb_agg(jsonb_build_object('id', ev.id, 'kind', ev.kind, 'author_id', ev.author_id, 'body', ev.body, 'attachments', ev.attachments, 'created_at', ev.created_at) order by ev.created_at), '[]') from dispute_evidence ev where ev.dispute_id = p_dispute and (v_mediator or ev.kind <> 'mediator_note') and (v_party or v_mediator)),
    'bundle', (select coalesce(jsonb_agg(b.evidence_id), '[]') from dispute_bundle_items b where b.dispute_id = p_dispute),
    'info_requests', (select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at), '[]') from dispute_info_requests i where i.dispute_id = p_dispute and (v_mediator or i.asked_of = auth.uid() or v_party)),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'author_id', m.author_id, 'author_kind', m.author_kind, 'body', m.body, 'created_at', m.created_at) order by m.created_at), '[]') from dispute_messages m where m.dispute_id = p_dispute and (v_party or v_mediator)),
    'restrictions', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]') from dispute_chat_restrictions x where x.dispute_id = p_dispute),
    'proposals', (select coalesce(jsonb_agg(to_jsonb(pp) || jsonb_build_object('responses', (select coalesce(jsonb_agg(jsonb_build_object('user_id', rr.user_id, 'decision', rr.decision, 'reason', rr.reason, 'created_at', rr.created_at)), '[]') from dispute_proposal_responses rr where rr.proposal_id = pp.id)) order by pp.version), '[]') from dispute_proposals pp where pp.dispute_id = p_dispute and (v_mediator or pp.status <> 'draft') and (v_party or v_mediator or v_staff)),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'status', t.status, 'amount_minor', t.amount_minor, 'currency', t.currency, 'failure_reason', t.failure_reason, 'needs_second_approval', t.needs_second_approval, 'approved_by', case when v_staff then t.approved_by end, 'created_at', t.created_at) order by t.created_at), '[]') from dispute_execution_tasks t where t.dispute_id = p_dispute),
    'my', jsonb_build_object('user_id', auth.uid(), 'is_party', v_party, 'is_mediator', v_mediator and v_d.mediator_id = auth.uid(), 'is_staff', v_staff)
  ) into r;
  return r;
end $$;
grant execute on function dispute_case(uuid) to authenticated;

-- Hash chain check: true when no event was altered or removed.
create or replace function dispute_verify_chain(p_dispute uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
declare e record; v_prev text := null; v_expected text; v_seq bigint := 0;
begin
  perform assert_staff(array['dispute_mediator','support_lead','jury_coordinator','finance_operator']);
  for e in select * from dispute_events where dispute_id = p_dispute order by seq loop
    v_seq := v_seq + 1;
    if e.seq <> v_seq or e.prev_hash is distinct from v_prev then return false; end if;
    v_expected := encode(sha256(convert_to(coalesce(v_prev, '') || '|' || e.dispute_id::text || '|' || e.seq::text || '|' || e.kind || '|' || coalesce(e.actor_id::text, '') || '|' || e.detail::text || '|' || e.created_at::text, 'UTF8')), 'hex');
    if v_expected <> e.hash then return false; end if;
    v_prev := e.hash;
  end loop;
  return true;
end $$;
grant execute on function dispute_verify_chain(uuid) to authenticated;

do $$ declare t text; begin
  foreach t in array array['disputes','dispute_events','dispute_messages','dispute_proposals','dispute_proposal_responses','dispute_execution_tasks'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
