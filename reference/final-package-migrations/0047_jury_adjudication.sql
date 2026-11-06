-- 0047: community jury and external adjudication. Eligibility is rules-based, selection is random and verifiable, ballots are secret,
-- and a decision is binding only if every party has accepted the adjudication terms. A decision never pays anyone by itself:
-- it creates execution tasks that finance staff approve (after the appeal window).

create table if not exists jury_policy (
  id boolean primary key default true check (id),
  panel_size int not null default 5 check (panel_size between 3 and 15 and panel_size % 2 = 1),
  quorum int not null default 3 check (quorum >= 1),
  threshold_bps int not null default 5001 check (threshold_bps between 5001 and 10000),   -- share of non-abstaining votes the leading option needs
  voting_window_hours int not null default 72 check (voting_window_hours between 1 and 720),
  min_account_age_days int not null default 90,
  min_completed_transactions int not null default 3,
  require_verified boolean not null default true,
  require_same_country boolean not null default false,
  max_active_assignments int not null default 3,
  max_replacements int not null default 6,
  appeal_window_hours int not null default 48,
  max_appeals int not null default 1,
  reward_enabled boolean not null default false,      -- reserved; no payment is implemented. Must never depend on which side wins.
  check (quorum <= panel_size)
);
insert into jury_policy default values on conflict do nothing;
alter table jury_policy enable row level security;
create policy jury_policy_read on jury_policy for select using (auth.uid() is not null);

-- Account-level risk flags set by staff (fraud findings etc.); any active flag makes a person ineligible to judge.
create table if not exists user_risk_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('fraud_finding','collusion_suspected','abuse','other')),
  note text not null,
  active boolean not null default true,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);
alter table user_risk_flags enable row level security;
create policy user_risk_flags_admin on user_risk_flags for select using (caller_is_platform_admin());

create table if not exists jury_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  opted_in boolean not null default false,
  confidentiality_agreed_at timestamptz,
  languages text[] not null default '{}',
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);
alter table jury_profiles enable row level security;
create policy jury_profiles_own on jury_profiles for select using (user_id = auth.uid());

create table if not exists jury_panels (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  round int not null default 1,
  status text not null default 'forming' check (status in ('forming','voting','decided','inconclusive','cancelled')),
  binding boolean not null,
  policy jsonb not null,
  options jsonb not null,                    -- [{id, label, seller_bps}]
  selection_method text not null default 'random_hash_ranking_v1',
  selection_seed text not null,
  seed_commitment text not null,
  replacements_used int not null default 0,
  opens_at timestamptz, closes_at timestamptz,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (dispute_id, round)
);
create table if not exists jury_assignments (
  id uuid primary key default gen_random_uuid(),
  panel_id uuid not null references jury_panels(id) on delete cascade,
  juror_id uuid not null references profiles(id),
  alias text not null,
  status text not null default 'invited' check (status in ('invited','accepted','declined','recused','replaced','voted')),
  conflict_note text,
  invited_at timestamptz not null default now(),
  responded_at timestamptz,
  voted_at timestamptz,
  unique (panel_id, juror_id)
);
create index if not exists jury_assignments_juror_idx on jury_assignments(juror_id, status);
create table if not exists jury_votes (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique references jury_assignments(id) on delete cascade,
  panel_id uuid not null references jury_panels(id) on delete cascade,
  option_id text,                 -- null = abstain
  reasoning text check (reasoning is null or char_length(reasoning) <= 2000),
  cast_at timestamptz not null default now()
);
create trigger jury_votes_append_only before update or delete on jury_votes for each row execute function block_ledger_mutation();
create table if not exists jury_deliberation_messages (
  id uuid primary key default gen_random_uuid(),
  panel_id uuid not null references jury_panels(id) on delete cascade,
  assignment_id uuid not null references jury_assignments(id),
  body text not null check (char_length(trim(body)) between 1 and 1500),
  created_at timestamptz not null default now()
);
create trigger jury_deliberation_append_only before update or delete on jury_deliberation_messages for each row execute function block_ledger_mutation();
create table if not exists jury_decisions (
  id uuid primary key default gen_random_uuid(),
  panel_id uuid not null unique references jury_panels(id) on delete cascade,
  dispute_id uuid not null references disputes(id) on delete cascade,
  option_id text not null,
  option_label text not null,
  seller_bps int check (seller_bps between 0 and 10000),
  tally jsonb not null,
  statement text not null,
  excerpts jsonb not null default '[]',
  binding boolean not null,
  seed_revealed text not null,
  published_at timestamptz not null default now(),
  appeal_deadline timestamptz not null
);
create trigger jury_decisions_append_only before update or delete on jury_decisions for each row execute function block_ledger_mutation();
create table if not exists jury_appeals (
  id uuid primary key default gen_random_uuid(),
  decision_id uuid not null references jury_decisions(id) on delete cascade,
  dispute_id uuid not null references disputes(id) on delete cascade,
  filed_by uuid not null references profiles(id),
  grounds text not null check (grounds in ('procedural_error','new_evidence','juror_conflict','legal_exception')),
  statement text not null check (char_length(trim(statement)) >= 20),
  status text not null default 'filed' check (status in ('filed','accepted','denied')),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create table if not exists dispute_external_reviewers (
  id uuid primary key default gen_random_uuid(),
  dispute_id uuid not null references disputes(id) on delete cascade,
  user_id uuid not null references profiles(id),
  reviewer_kind text not null check (reviewer_kind in ('independent_mediator','logistics_specialist','technical_expert','commercial_specialist','other')),
  cost_bearer text not null check (cost_bearer in ('platform','claimant','respondent','split')),
  requested_by uuid not null references profiles(id),
  approved_by uuid references profiles(id),
  consents jsonb not null default '{}',          -- {user_id: true|false}
  all_parties_consented boolean not null default false,
  access_expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (dispute_id, user_id)
);
alter table jury_panels enable row level security; alter table jury_assignments enable row level security; alter table jury_votes enable row level security;
alter table jury_deliberation_messages enable row level security; alter table jury_decisions enable row level security; alter table jury_appeals enable row level security;
alter table dispute_external_reviewers enable row level security;
-- A juror reads only their own assignment and their own vote. Nobody can read other ballots while voting is open.
create policy jury_assignments_own on jury_assignments for select using (juror_id = auth.uid());
create policy jury_votes_own on jury_votes for select using (exists (select 1 from jury_assignments a where a.id = assignment_id and a.juror_id = auth.uid()));
create policy jury_panels_staff on jury_panels for select using (staff_has_role('jury_coordinator'));
create policy jury_decisions_party on jury_decisions for select using (_dispute_party(dispute_id) or staff_has_any_role(array['jury_coordinator','dispute_mediator','finance_operator']));
create policy jury_appeals_party on jury_appeals for select using (_dispute_party(dispute_id) or staff_has_role('jury_coordinator'));
create policy external_reviewers_party on dispute_external_reviewers for select using (_dispute_party(dispute_id) or user_id = auth.uid() or staff_has_any_role(array['jury_coordinator','dispute_mediator']));

-- ---- Eligibility ---------------------------------------------------------------------------------------------------
-- Returns the reasons a person cannot judge this dispute. An empty list means eligible.
create or replace function jury_ineligibility(p_user uuid, p_dispute uuid) returns text[] language plpgsql stable security definer set search_path = public as $$
declare v_d disputes; v_pol jury_policy; v_prof profiles; v_jp jury_profiles; r text[] := '{}'; v_done int; v_active int;
begin
  select * into v_d from disputes where id = p_dispute; select * into v_pol from jury_policy;
  select * into v_prof from profiles where id = p_user; select * into v_jp from jury_profiles where user_id = p_user;
  if v_prof.id is null then return array['unknown_person']; end if;
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_user) then r := r || 'party_to_dispute'::text; end if;
  if exists (select 1 from staff_members where user_id = p_user and active) then r := r || 'staff_member'::text; end if;
  if not coalesce(v_jp.opted_in, false) then r := r || 'not_opted_in'::text; end if;
  if v_jp.confidentiality_agreed_at is null then r := r || 'no_confidentiality_agreement'::text; end if;
  if v_pol.require_verified and v_prof.verification_status <> 'verified' then r := r || 'not_verified'::text; end if;
  if v_prof.created_at > now() - make_interval(days => v_pol.min_account_age_days) then r := r || 'account_too_new'::text; end if;
  select count(*) into v_done from orders o where o.status in ('SETTLED','CLOSED','RESOLVED') and p_user in (o.buyer_id, o.seller_id, o.agent_id);
  if v_done < v_pol.min_completed_transactions then r := r || 'too_few_completed_transactions'::text; end if;
  if exists (select 1 from user_risk_flags where user_id = p_user and active) then r := r || 'risk_flag'::text; end if;
  -- Conflict of interest: dealt with any party in the last year, or shares a phone number with one.
  if exists (select 1 from orders o join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (o.buyer_id, o.seller_id, o.agent_id) where p_user in (o.buyer_id, o.seller_id, o.agent_id) and o.created_at > now() - interval '365 days')
     or exists (select 1 from sourcing_requests sr join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (sr.client_id, sr.sourcer_id) where p_user in (sr.client_id, sr.sourcer_id) and sr.created_at > now() - interval '365 days') then
    r := r || 'recent_dealings_with_party'::text;
  end if;
  if v_prof.phone is not null and exists (select 1 from dispute_participants dp join profiles pp on pp.id = dp.user_id where dp.dispute_id = p_dispute and pp.phone = v_prof.phone) then r := r || 'shared_contact_with_party'::text; end if;
  if v_pol.require_same_country and not exists (select 1 from dispute_participants dp join profiles pp on pp.id = dp.user_id where dp.dispute_id = p_dispute and pp.country = coalesce(v_jp.country, v_prof.country)) then r := r || 'country_mismatch'::text; end if;
  select count(*) into v_active from jury_assignments a join jury_panels p on p.id = a.panel_id where a.juror_id = p_user and a.status in ('invited','accepted') and p.status in ('forming','voting');
  if v_active >= v_pol.max_active_assignments then r := r || 'too_many_active_cases'::text; end if;
  if exists (select 1 from jury_assignments a join jury_panels p on p.id = a.panel_id where p.dispute_id = p_dispute and a.juror_id = p_user and a.status in ('recused','declined','replaced')) then r := r || 'previously_removed_from_case'::text; end if;
  return r;
end $$;
revoke all on function jury_ineligibility(uuid, uuid) from public, anon, authenticated;
grant execute on function jury_ineligibility(uuid, uuid) to service_role;

create or replace function jury_opt_in(p_languages text[], p_country text, p_agree boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if not coalesce(p_agree, false) then raise exception 'You must agree to keep case details confidential.'; end if;
  insert into jury_profiles (user_id, opted_in, confidentiality_agreed_at, languages, country) values (auth.uid(), true, now(), coalesce(p_languages, '{}'), p_country)
  on conflict (user_id) do update set opted_in = true, confidentiality_agreed_at = coalesce(jury_profiles.confidentiality_agreed_at, now()), languages = excluded.languages, country = excluded.country, updated_at = now();
end $$;
grant execute on function jury_opt_in(text[], text, boolean) to authenticated;
create or replace function jury_opt_out() returns void language sql security definer set search_path = public as $$
  update jury_profiles set opted_in = false, updated_at = now() where user_id = auth.uid()
$$;
grant execute on function jury_opt_out() to authenticated;
create or replace function jury_my_profile() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select to_jsonb(j) from jury_profiles j where user_id = auth.uid()), jsonb_build_object('opted_in', false))
$$;
grant execute on function jury_my_profile() to authenticated;

-- ---- Panel formation ---------------------------------------------------------------------------------------------------
create or replace function _jury_pick(p_panel uuid, p_dispute uuid, p_seed text, p_count int) returns int language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_alias int; v_phones text[];
begin
  select coalesce(array_agg(pr.phone) filter (where pr.phone is not null), '{}') into v_phones from jury_assignments a join profiles pr on pr.id = a.juror_id where a.panel_id = p_panel and a.status in ('invited','accepted');
  select count(*) into v_alias from jury_assignments where panel_id = p_panel;
  for r in select j.user_id, pr.phone from jury_profiles j join profiles pr on pr.id = j.user_id where j.opted_in order by encode(sha256(convert_to(p_seed || ':' || j.user_id::text, 'UTF8')), 'hex') loop
    exit when v_n >= p_count;
    if exists (select 1 from jury_assignments where panel_id = p_panel and juror_id = r.user_id) then continue; end if;
    if cardinality(jury_ineligibility(r.user_id, p_dispute)) > 0 then continue; end if;
    if r.phone is not null and r.phone = any(v_phones) then continue; end if;      -- anti-Sybil: one person per phone on a panel
    v_alias := v_alias + 1;
    insert into jury_assignments (panel_id, juror_id, alias) values (p_panel, r.user_id, 'Juror ' || v_alias);
    if r.phone is not null then v_phones := v_phones || r.phone; end if;
    perform _notify(r.user_id, 'jury_invitation', 'You were selected for jury service', 'Open Jury in your account to review the invitation. You can decline or declare a conflict.');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function _jury_pick(uuid, uuid, text, int) from public, anon, authenticated;

-- Coordinators form panels; parties never choose jurors. The seed is committed (hash) at formation and revealed with the decision.
create or replace function jury_form_panel(p_dispute uuid, p_options jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_d disputes; v_pol jury_policy; v_seed text; v_id uuid; v_round int; v_binding boolean; v_got int; o jsonb; v_prev_appeal boolean;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into v_d from disputes where id = p_dispute for update;
  if not found then raise exception 'Dispute not found.'; end if;
  if v_d.status not in ('escalated','appealed') then raise exception 'A jury can only be formed for an escalated dispute (this one is %).', v_d.status using errcode = 'check_violation'; end if;
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = auth.uid()) then raise exception 'You can''t coordinate a jury for a dispute you take part in.' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) < 2 then raise exception 'A ballot needs at least two options.'; end if;
  for o in select * from jsonb_array_elements(p_options) loop
    if (o->>'id') is null or (o->>'label') is null or (o->>'seller_bps') is null or (o->>'seller_bps')::int not between 0 and 10000 then raise exception 'Each option needs an id, a label and a seller share between 0 and 10000.'; end if;
  end loop;
  if exists (select 1 from jury_panels where dispute_id = p_dispute and status in ('forming','voting')) then raise exception 'A panel is already active for this dispute.'; end if;
  select * into v_pol from jury_policy;
  select coalesce(max(round), 0) + 1 into v_round from jury_panels where dispute_id = p_dispute;
  -- Binding only if every party agreed to the adjudication terms; otherwise the outcome is a recommendation.
  select bool_and(has_accepted_current_adjudication_terms(user_id)) into v_binding from dispute_participants where dispute_id = p_dispute;
  v_seed := encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text || p_dispute::text, 'UTF8')), 'hex');
  insert into jury_panels (dispute_id, round, binding, policy, options, selection_seed, seed_commitment, created_by)
  values (p_dispute, v_round, coalesce(v_binding, false), to_jsonb(v_pol), p_options, v_seed, encode(sha256(convert_to(v_seed, 'UTF8')), 'hex'), auth.uid()) returning id into v_id;
  v_got := _jury_pick(v_id, p_dispute, v_seed, v_pol.panel_size);
  if v_got < v_pol.panel_size then
    update jury_panels set status = 'cancelled' where id = v_id;
    perform _dispute_log(p_dispute, 'jury_unavailable', jsonb_build_object('wanted', v_pol.panel_size, 'found', v_got));
    raise exception 'Only % eligible people could be invited (% needed). Add external adjudication or wait for more eligible jurors.', v_got, v_pol.panel_size using errcode = 'check_violation';
  end if;
  perform _dispute_log(p_dispute, 'jury_formed', jsonb_build_object('panel', v_id, 'round', v_round, 'binding', coalesce(v_binding, false), 'seed_commitment', encode(sha256(convert_to(v_seed, 'UTF8')), 'hex')));
  perform _dispute_notify_parties(p_dispute, 'jury_formed', 'A community panel is being formed (' || v_d.ref || ')', 'Panel members are chosen by rule, not by either side. You will be told when voting opens.');
  return v_id;
end $$;
grant execute on function jury_form_panel(uuid, jsonb) to authenticated;

create or replace function jury_respond_invitation(p_assignment uuid, p_response text, p_note text default null) returns text language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels; v_accepted int; v_need int; v_got int;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid() for update;
  if not found then raise exception 'Invitation not found.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id for update;
  if a.status <> 'invited' or pn.status <> 'forming' then raise exception 'This invitation can no longer be answered.' using errcode = 'check_violation'; end if;
  if p_response = 'accept' then
    if cardinality(array_remove(jury_ineligibility(auth.uid(), pn.dispute_id), 'too_many_active_cases')) > 0 then raise exception 'You are no longer eligible for this case.' using errcode = 'check_violation'; end if;
    update jury_assignments set status = 'accepted', responded_at = now() where id = p_assignment;
  elsif p_response in ('decline','recuse') then
    if p_response = 'recuse' and char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Describe the conflict.'; end if;
    update jury_assignments set status = case when p_response = 'recuse' then 'recused' else 'declined' end, responded_at = now(), conflict_note = p_note where id = p_assignment;
    if pn.replacements_used < (pn.policy->>'max_replacements')::int then
      update jury_panels set replacements_used = replacements_used + 1 where id = pn.id;
      v_got := _jury_pick(pn.id, pn.dispute_id, pn.selection_seed || ':r' || (pn.replacements_used + 1), 1);
    end if;
    -- Not enough people left (and no one eligible to replace them): stop, so the case can go to an outside specialist.
    if (select count(*) from jury_assignments where panel_id = pn.id and status in ('invited','accepted')) < (pn.policy->>'panel_size')::int then
      update jury_panels set status = 'cancelled' where id = pn.id;
      perform _dispute_log(pn.dispute_id, 'jury_unavailable', jsonb_build_object('panel', pn.id));
      return 'panel_cancelled';
    end if;
  else raise exception 'Answer accept, decline or recuse.'; end if;
  select count(*) into v_accepted from jury_assignments where panel_id = pn.id and status = 'accepted';
  v_need := (pn.policy->>'panel_size')::int;
  if v_accepted >= v_need then
    update jury_panels set status = 'voting', opens_at = now(), closes_at = now() + make_interval(hours => (pn.policy->>'voting_window_hours')::int) where id = pn.id;
    perform _dispute_set_status(pn.dispute_id, 'jury_voting');
    perform _dispute_log(pn.dispute_id, 'jury_voting_opened', jsonb_build_object('panel', pn.id));
    perform _dispute_notify_parties(pn.dispute_id, 'jury_voting_opened', 'Jury voting has started', 'The panel has until the deadline to vote. You will be told the result.');
    return 'voting_opened';
  end if;
  return p_response;
end $$;
grant execute on function jury_respond_invitation(uuid, text, text) to authenticated;

-- ---- What a juror sees ---------------------------------------------------------------------------------------------------
create or replace function jury_my_assignments() returns table (assignment_id uuid, panel_id uuid, dispute_ref text, status text, panel_status text, alias text, closes_at timestamptz, has_voted boolean)
language sql stable security definer set search_path = public as $$
  select a.id, a.panel_id, d.ref, a.status, p.status, a.alias, p.closes_at, exists (select 1 from jury_votes v where v.assignment_id = a.id)
  from jury_assignments a join jury_panels p on p.id = a.panel_id join disputes d on d.id = p.dispute_id where a.juror_id = auth.uid() order by a.invited_at desc
$$;
grant execute on function jury_my_assignments() to authenticated;

-- A masked case file: roles instead of names, the curated bundle instead of the whole record, no identity, banking or verification data.
create or replace function jury_case_file(p_assignment uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels; d disputes; r jsonb;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid();
  if not found then raise exception 'Not found.' using errcode = 'insufficient_privilege'; end if;
  if a.status not in ('invited','accepted','voted') then raise exception 'You are no longer on this panel.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id; select * into d from disputes where id = pn.dispute_id;
  perform log_sensitive_access('view_case_bundle', d.subject_type, d.subject_id, d.id, 'Jury service');
  select jsonb_build_object(
    'assignment', jsonb_build_object('id', a.id, 'alias', a.alias, 'status', a.status),
    'panel', jsonb_build_object('id', pn.id, 'status', pn.status, 'closes_at', pn.closes_at, 'binding', pn.binding, 'options', pn.options, 'quorum', pn.policy->'quorum', 'threshold_bps', pn.policy->'threshold_bps', 'seed_commitment', pn.seed_commitment),
    'case', jsonb_build_object('ref', d.ref, 'category', d.category, 'summary', d.description, 'requested_outcome', d.requested_outcome, 'amount_minor', d.amount_minor, 'currency', d.currency, 'subject_type', d.subject_type),
    'parties', (select coalesce(jsonb_agg(jsonb_build_object('role', p.party_role)), '[]') from dispute_participants p where p.dispute_id = d.id),
    'bundle', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'from_role', (select pp.party_role from dispute_participants pp where pp.dispute_id = d.id and pp.user_id = e.author_id), 'body', e.body, 'attachments', e.attachments, 'created_at', e.created_at) order by e.created_at), '[]')
               from dispute_bundle_items b join dispute_evidence e on e.id = b.evidence_id where b.dispute_id = d.id),
    'mediator_report', (select coalesce(jsonb_agg(jsonb_build_object('version', pp.version, 'summary', pp.summary, 'findings', pp.findings, 'facts', pp.established_facts, 'outcome_kind', pp.outcome_kind, 'seller_bps', pp.seller_bps, 'status', pp.status,
               'rejections', (select coalesce(jsonb_agg(jsonb_build_object('role', (select dp2.party_role from dispute_participants dp2 where dp2.dispute_id = d.id and dp2.user_id = rr.user_id), 'reason', rr.reason)), '[]') from dispute_proposal_responses rr where rr.proposal_id = pp.id and rr.decision = 'reject')) order by pp.version), '[]')
               from dispute_proposals pp where pp.dispute_id = d.id and pp.status <> 'draft'),
    'rules', jsonb_build_object('how_it_works', 'You vote for one option on the ballot or abstain. The leading option must reach the threshold among non-abstaining votes and the panel must reach quorum, otherwise no decision is made. Votes are secret. Decide only on what is in this file.'),
    'my_vote', (select jsonb_build_object('option_id', v.option_id, 'reasoning', v.reasoning, 'cast_at', v.cast_at) from jury_votes v where v.assignment_id = a.id),
    'deliberation', (select coalesce(jsonb_agg(jsonb_build_object('alias', x.alias, 'body', m.body, 'created_at', m.created_at) order by m.created_at), '[]') from jury_deliberation_messages m join jury_assignments x on x.id = m.assignment_id where m.panel_id = pn.id)
  ) into r;
  return r;
end $$;
grant execute on function jury_case_file(uuid) to authenticated;

create or replace function jury_post_deliberation(p_assignment uuid, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid();
  if not found or a.status not in ('accepted','voted') then raise exception 'Not allowed.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id;
  if pn.status <> 'voting' then raise exception 'Deliberation is open only while voting is open.' using errcode = 'check_violation'; end if;
  insert into jury_deliberation_messages (panel_id, assignment_id, body) values (pn.id, a.id, p_body);
end $$;
grant execute on function jury_post_deliberation(uuid, text) to authenticated;

-- ---- Voting ------------------------------------------------------------------------------------------------------------------
create or replace function jury_cast_vote(p_assignment uuid, p_option text, p_reasoning text default null) returns void language plpgsql security definer set search_path = public as $$
declare a jury_assignments; pn jury_panels;
begin
  select * into a from jury_assignments where id = p_assignment and juror_id = auth.uid() for update;
  if not found then raise exception 'Not found.' using errcode = 'insufficient_privilege'; end if;
  select * into pn from jury_panels where id = a.panel_id for update;
  if a.status <> 'accepted' then raise exception 'You can only vote after accepting, and only once.' using errcode = 'check_violation'; end if;
  if pn.status <> 'voting' or pn.closes_at < now() then raise exception 'Voting is closed.' using errcode = 'check_violation'; end if;
  if p_option is not null and not exists (select 1 from jsonb_array_elements(pn.options) o where o->>'id' = p_option) then raise exception 'That is not an option on this ballot.'; end if;
  if p_option is not null and char_length(trim(coalesce(p_reasoning, ''))) < 10 then raise exception 'Give a short reason for your vote (at least 10 characters).'; end if;
  insert into jury_votes (assignment_id, panel_id, option_id, reasoning) values (a.id, pn.id, p_option, p_reasoning);
  update jury_assignments set status = 'voted', voted_at = now() where id = a.id;
end $$;
grant execute on function jury_cast_vote(uuid, text, text) to authenticated;

-- Count the ballots once the window has closed or everyone has voted. Pure counting: the outcome is whatever the rules give.
create or replace function jury_close_panel(p_panel uuid, p_statement text) returns text language plpgsql security definer set search_path = public as $$
declare pn jury_panels; v_voted int; v_accepted int; v_abstain int; v_cast int; v_total int; v_lead text; v_lead_n int := 0; v_second_n int := 0; v_opt jsonb; v_tally jsonb; v_quorum int; v_thr int; v_dec uuid; v_pol jury_policy; v_tasks int; v_exc jsonb; v_appeal timestamptz;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into pn from jury_panels where id = p_panel for update;
  if not found or pn.status <> 'voting' then raise exception 'This panel is not voting.' using errcode = 'check_violation'; end if;
  select count(*) into v_accepted from jury_assignments where panel_id = p_panel and status in ('accepted','voted');
  select count(*) into v_voted from jury_votes where panel_id = p_panel;
  if pn.closes_at > now() and v_voted < v_accepted then raise exception 'Voting is still open until % and not everyone has voted.', pn.closes_at using errcode = 'check_violation'; end if;
  v_quorum := (pn.policy->>'quorum')::int; v_thr := (pn.policy->>'threshold_bps')::int;
  select count(*) filter (where option_id is null), count(*) into v_abstain, v_cast from jury_votes where panel_id = p_panel;
  v_total := v_cast - v_abstain;
  select jsonb_object_agg(o->>'id', coalesce((select count(*) from jury_votes v where v.panel_id = p_panel and v.option_id = o->>'id'), 0)) into v_tally from jsonb_array_elements(pn.options) o;
  select key, value::int into v_lead, v_lead_n from jsonb_each_text(v_tally) order by value::int desc, key limit 1;
  select coalesce(max(value::int), 0) into v_second_n from (select value from jsonb_each_text(v_tally) order by value::int desc offset 1) s;
  v_tally := jsonb_build_object('counts', v_tally, 'abstain', v_abstain, 'cast', v_cast, 'quorum', v_quorum, 'quorum_met', v_cast >= v_quorum, 'threshold_bps', v_thr);
  -- No decision without quorum, a clear leader (no tie) and the threshold among non-abstaining votes.
  if v_cast < v_quorum or v_total = 0 or v_lead_n = v_second_n or (v_lead_n * 10000 / v_total) < v_thr then
    update jury_panels set status = 'inconclusive', decided_at = now() where id = p_panel;
    perform _dispute_set_status(pn.dispute_id, 'escalated');
    perform _dispute_log(pn.dispute_id, 'jury_inconclusive', jsonb_build_object('panel', p_panel, 'tally', v_tally, 'seed', pn.selection_seed));
    perform _dispute_notify_parties(pn.dispute_id, 'jury_inconclusive', 'The panel could not reach a decision', 'No decision was made. The case will be handled by the next step in the process.');
    return 'inconclusive';
  end if;
  if char_length(trim(coalesce(p_statement, ''))) < 20 then raise exception 'Write a decision statement (at least 20 characters).'; end if;
  select o into v_opt from jsonb_array_elements(pn.options) o where o->>'id' = v_lead;
  select * into v_pol from jury_policy;
  v_appeal := now() + make_interval(hours => (pn.policy->>'appeal_window_hours')::int);
  select coalesce(jsonb_agg(excerpt), '[]') into v_exc from (select jsonb_build_object('reasoning', v.reasoning) as excerpt from jury_votes v where v.panel_id = p_panel and v.option_id = v_lead and v.reasoning is not null order by v.cast_at limit 5) x;
  insert into jury_decisions (panel_id, dispute_id, option_id, option_label, seller_bps, tally, statement, excerpts, binding, seed_revealed, appeal_deadline)
  values (p_panel, pn.dispute_id, v_lead, v_opt->>'label', (v_opt->>'seller_bps')::int, v_tally, p_statement, v_exc, pn.binding, pn.selection_seed, v_appeal) returning id into v_dec;
  update jury_panels set status = 'decided', decided_at = now() where id = p_panel;
  perform _dispute_set_status(pn.dispute_id, 'decided');
  update disputes set outcome_kind = 'jury' where id = pn.dispute_id;
  perform _dispute_log(pn.dispute_id, 'jury_decided', jsonb_build_object('panel', p_panel, 'decision', v_dec, 'tally', v_tally, 'binding', pn.binding, 'seed', pn.selection_seed));
  if pn.binding then
    v_tasks := _dispute_create_tasks(pn.dispute_id, 'jury_decision', v_dec, case (v_opt->>'seller_bps')::int when 10000 then 'release_to_seller' when 0 then 'refund_buyer' else 'split' end, (v_opt->>'seller_bps')::int, p_statement);
    update dispute_execution_tasks set not_before = v_appeal where source_id = v_dec and source_type = 'jury_decision';
  end if;
  perform _dispute_notify_parties(pn.dispute_id, 'jury_decided', 'The panel reached a decision', case when pn.binding then 'Read the decision and reasons. You can appeal until ' || to_char(v_appeal, 'YYYY-MM-DD HH24:MI') || ' UTC on limited grounds.' else 'The panel''s recommendation is available to read. It is not binding because not every party accepted the adjudication terms.' end);
  return 'decided';
end $$;
grant execute on function jury_close_panel(uuid, text) to authenticated;

-- Panel result as the parties may see it: aggregate only; individual ballots stay secret.
create or replace function jury_decision_for_dispute(p_dispute uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (_dispute_party(p_dispute) or staff_has_any_role(array['jury_coordinator','dispute_mediator','finance_operator'])) then raise exception 'You don''t have access to this dispute.' using errcode = 'insufficient_privilege'; end if;
  select jsonb_build_object('decision', to_jsonb(d), 'panel', jsonb_build_object('round', p.round, 'binding', p.binding, 'seed_commitment', p.seed_commitment, 'selection_method', p.selection_method, 'policy', p.policy),
    'appeals', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'grounds', a.grounds, 'status', a.status, 'created_at', a.created_at)), '[]') from jury_appeals a where a.decision_id = d.id))
  into r from jury_decisions d join jury_panels p on p.id = d.panel_id where d.dispute_id = p_dispute order by d.published_at desc limit 1;
  return r;
end $$;
grant execute on function jury_decision_for_dispute(uuid) to authenticated;

-- ---- Appeals ------------------------------------------------------------------------------------------------------------------
create or replace function jury_file_appeal(p_decision uuid, p_grounds text, p_statement text) returns uuid language plpgsql security definer set search_path = public as $$
declare d jury_decisions; v_max int; v_id uuid;
begin
  select * into d from jury_decisions where id = p_decision;
  if not found or not _dispute_party(d.dispute_id) then raise exception 'Decision not found.' using errcode = 'insufficient_privilege'; end if;
  if d.appeal_deadline < now() then raise exception 'The appeal window has closed.' using errcode = 'check_violation'; end if;
  select max_appeals into v_max from jury_policy;
  if (select count(*) from jury_appeals where dispute_id = d.dispute_id) >= v_max then raise exception 'This dispute has used its appeal.' using errcode = 'check_violation'; end if;
  insert into jury_appeals (decision_id, dispute_id, filed_by, grounds, statement) values (p_decision, d.dispute_id, auth.uid(), p_grounds, p_statement) returning id into v_id;
  update dispute_execution_tasks set not_before = 'infinity' where source_id = p_decision and source_type = 'jury_decision' and status in ('pending_approval','approved');
  perform _dispute_set_status(d.dispute_id, 'appealed');
  perform _dispute_log(d.dispute_id, 'appeal_filed', jsonb_build_object('appeal', v_id, 'grounds', p_grounds));
  return v_id;
end $$;
grant execute on function jury_file_appeal(uuid, text, text) to authenticated;

create or replace function jury_review_appeal(p_appeal uuid, p_accept boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare a jury_appeals;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into a from jury_appeals where id = p_appeal for update;
  if not found or a.status <> 'filed' then raise exception 'No pending appeal found.'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 10 then raise exception 'Explain the decision on the appeal.'; end if;
  if exists (select 1 from dispute_participants where dispute_id = a.dispute_id and user_id = auth.uid()) then raise exception 'Conflict of interest.' using errcode = 'insufficient_privilege'; end if;
  update jury_appeals set status = case when p_accept then 'accepted' else 'denied' end, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note where id = p_appeal;
  if p_accept then
    update dispute_execution_tasks set status = 'cancelled', updated_at = now() where source_id = a.decision_id and source_type = 'jury_decision' and status in ('pending_approval','approved');
    perform _dispute_log(a.dispute_id, 'appeal_accepted', jsonb_build_object('appeal', p_appeal));
    -- The dispute stays "appealed" until a new panel is formed (jury_form_panel accepts that state).
  else
    update dispute_execution_tasks set not_before = now() where source_id = a.decision_id and source_type = 'jury_decision' and not_before = 'infinity';
    perform _dispute_set_status(a.dispute_id, 'decided');
    perform _dispute_log(a.dispute_id, 'appeal_denied', jsonb_build_object('appeal', p_appeal));
  end if;
  perform _dispute_notify_parties(a.dispute_id, 'appeal_reviewed', 'Appeal ' || case when p_accept then 'accepted' else 'denied' end, p_note);
end $$;
grant execute on function jury_review_appeal(uuid, boolean, text) to authenticated;

-- After a non-binding recommendation or an inconclusive vote the mediator can start execution only via a normal accepted proposal.
-- A decided dispute whose appeal window ended with no appeal and no tasks to run can be closed out by the coordinator.
create or replace function jury_finalize_without_tasks(p_dispute uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_staff(array['jury_coordinator']);
  if not exists (select 1 from disputes where id = p_dispute and status = 'decided') then raise exception 'Nothing to finalize.'; end if;
  if exists (select 1 from dispute_execution_tasks where dispute_id = p_dispute and status not in ('succeeded','cancelled')) then raise exception 'Payment tasks are still open.'; end if;
  update disputes set resolution_summary = p_note where id = p_dispute;
  perform _dispute_set_status(p_dispute, 'resolved');
end $$;
grant execute on function jury_finalize_without_tasks(uuid, text) to authenticated;

-- ---- External specialists -----------------------------------------------------------------------------------------------------
-- A mediator requests; every party must consent; a coordinator approves; access is time-limited and limited to the curated bundle.
create or replace function dispute_request_external(p_dispute uuid, p_user uuid, p_kind text, p_cost_bearer text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_consents jsonb := '{}'; r record;
begin
  perform _assert_mediator(p_dispute);
  if exists (select 1 from dispute_participants where dispute_id = p_dispute and user_id = p_user) then raise exception 'A party can''t be the external reviewer.'; end if;
  if exists (select 1 from orders o join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (o.buyer_id, o.seller_id, o.agent_id) where p_user in (o.buyer_id, o.seller_id, o.agent_id))
     or exists (select 1 from sourcing_requests sr join dispute_participants dp on dp.dispute_id = p_dispute and dp.user_id in (sr.client_id, sr.sourcer_id) where p_user in (sr.client_id, sr.sourcer_id)) then
    raise exception 'This person has dealt with a party before; choose someone without a conflict.' using errcode = 'check_violation';
  end if;
  for r in select user_id from dispute_participants where dispute_id = p_dispute loop v_consents := v_consents || jsonb_build_object(r.user_id::text, null); end loop;
  insert into dispute_external_reviewers (dispute_id, user_id, reviewer_kind, cost_bearer, requested_by, consents) values (p_dispute, p_user, p_kind, p_cost_bearer, auth.uid(), v_consents) returning id into v_id;
  perform _dispute_log(p_dispute, 'external_requested', jsonb_build_object('request', v_id, 'kind', p_kind, 'cost_bearer', p_cost_bearer));
  perform _dispute_notify_parties(p_dispute, 'external_consent', 'Your consent is needed', 'An outside specialist has been proposed for your dispute. Review and answer in your Disputes page. Cost: ' || p_cost_bearer || '.');
  return v_id;
end $$;
grant execute on function dispute_request_external(uuid, uuid, text, text) to authenticated;

create or replace function dispute_external_consent(p_request uuid, p_accept boolean) returns void language plpgsql security definer set search_path = public as $$
declare x dispute_external_reviewers; v_all boolean;
begin
  select * into x from dispute_external_reviewers where id = p_request for update;
  if not found or not _dispute_party(x.dispute_id) then raise exception 'Not found.' using errcode = 'insufficient_privilege'; end if;
  if x.revoked_at is not null then raise exception 'This request was withdrawn.'; end if;
  update dispute_external_reviewers set consents = consents || jsonb_build_object(auth.uid()::text, p_accept) where id = p_request returning * into x;
  select not exists (select 1 from jsonb_each(x.consents) c where c.value is distinct from 'true'::jsonb) into v_all;
  update dispute_external_reviewers set all_parties_consented = coalesce(v_all, false), revoked_at = case when p_accept then revoked_at else now() end where id = p_request;
  perform _dispute_log(x.dispute_id, 'external_consent', jsonb_build_object('request', p_request, 'accept', p_accept));
end $$;
grant execute on function dispute_external_consent(uuid, boolean) to authenticated;

create or replace function dispute_approve_external(p_request uuid, p_hours int default 168) returns void language plpgsql security definer set search_path = public as $$
declare x dispute_external_reviewers;
begin
  perform assert_staff(array['jury_coordinator']);
  select * into x from dispute_external_reviewers where id = p_request for update;
  if not found then raise exception 'Not found.'; end if;
  if not x.all_parties_consented then raise exception 'Every party must consent first.' using errcode = 'check_violation'; end if;
  if x.requested_by = auth.uid() then raise exception 'Someone other than the requester must approve.' using errcode = 'insufficient_privilege'; end if;
  update dispute_external_reviewers set approved_by = auth.uid(), access_expires_at = now() + make_interval(hours => least(greatest(p_hours, 1), 720)) where id = p_request;
  perform _dispute_log(x.dispute_id, 'external_approved', jsonb_build_object('request', p_request));
  perform _notify(x.user_id, 'external_assignment', 'You were appointed on a dispute', 'Open the case in your account. Access ends automatically.');
end $$;
grant execute on function dispute_approve_external(uuid, int) to authenticated;

create or replace function dispute_external_case_file(p_dispute uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x dispute_external_reviewers; d disputes;
begin
  select * into x from dispute_external_reviewers where dispute_id = p_dispute and user_id = auth.uid() and revoked_at is null and all_parties_consented and access_expires_at > now();
  if not found then raise exception 'You don''t have access to this case.' using errcode = 'insufficient_privilege'; end if;
  select * into d from disputes where id = p_dispute;
  perform log_sensitive_access('view_case_bundle', d.subject_type, d.subject_id, p_dispute, 'External review');
  return jsonb_build_object('case', jsonb_build_object('ref', d.ref, 'category', d.category, 'summary', d.description, 'requested_outcome', d.requested_outcome, 'amount_minor', d.amount_minor, 'currency', d.currency),
    'expires_at', x.access_expires_at, 'kind', x.reviewer_kind,
    'bundle', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'from_role', (select pp.party_role from dispute_participants pp where pp.dispute_id = d.id and pp.user_id = e.author_id), 'body', e.body, 'attachments', e.attachments, 'created_at', e.created_at) order by e.created_at), '[]') from dispute_bundle_items b join dispute_evidence e on e.id = b.evidence_id where b.dispute_id = d.id));
end $$;
grant execute on function dispute_external_case_file(uuid) to authenticated;

create or replace function admin_set_risk_flag(p_user uuid, p_kind text, p_note text, p_active boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if p_user = auth.uid() then raise exception 'You can''t flag yourself.'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  insert into user_risk_flags (user_id, kind, note, active, created_by) values (p_user, p_kind, p_note, p_active, auth.uid());
  insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (auth.uid(), 'RISK_FLAG_SET', 'profile', p_user, jsonb_build_object('kind', p_kind, 'active', p_active));
end $$;
grant execute on function admin_set_risk_flag(uuid, text, text, boolean) to authenticated;
