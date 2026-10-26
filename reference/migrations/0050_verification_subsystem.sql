-- 0050: identity, business and credential verification.
-- Different things are tracked separately (contact, identity, business, AML screening, role credentials, payout account) and a person
-- may have some and not others. Raw national identifiers (NIN, BVN, ID numbers) and biometrics are never stored here: a provider
-- confirms them and we keep only the outcome, a provider reference and at most the last four characters.
-- Provider results come in through verification_apply_provider_result(), which only the server (service role) can call.

-- Definer functions (verification decisions) must be able to set profile verification even though the person making the decision is
-- not a platform administrator. The guards now apply to direct end-user writes only (current_user = the API role).
create or replace function profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated','anon') and not caller_is_platform_admin() then
    if new.role is distinct from old.role or new.is_platform_admin is distinct from old.is_platform_admin or new.verification_status is distinct from old.verification_status then
      raise exception 'Only TES operations can change role, admin access or verification.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
create or replace function seller_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated','anon') and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.on_time_rate := 0; new.trust_score := 0;
    elsif new.verification_status is distinct from old.verification_status or new.on_time_rate is distinct from old.on_time_rate or new.trust_score is distinct from old.trust_score then
      raise exception 'Only TES operations can change verification or trust scores.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
create or replace function agent_profiles_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_user in ('authenticated','anon') and not caller_is_platform_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.total_offered := 0; new.total_accepted := 0; new.total_declined := 0; new.total_expired := 0;
      new.total_completed := 0; new.total_failed := 0; new.rating := 5.0; new.last_failure_at := null;
    elsif new.verification_status is distinct from old.verification_status or new.rating is distinct from old.rating or new.last_failure_at is distinct from old.last_failure_at
       or new.total_offered is distinct from old.total_offered or new.total_accepted is distinct from old.total_accepted or new.total_declined is distinct from old.total_declined
       or new.total_expired is distinct from old.total_expired or new.total_completed is distinct from old.total_completed or new.total_failed is distinct from old.total_failed then
      raise exception 'Only TES operations can change verification, rating or delivery history.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

create sequence if not exists verification_case_seq;

-- ---- Policies: what each country needs for each role -----------------------------------------------------------------------
create table if not exists verification_policies (
  id uuid primary key default gen_random_uuid(),
  country text not null references countries(iso2),
  role text not null check (role in ('buyer','seller','sourcer','agent')),
  subject_type text not null check (subject_type in ('individual','business')),
  required_checks jsonb not null,        -- [{"check":"identity","providers":["smile_id"],"document_types":["passport","national_id","drivers_license"]}]
  capabilities jsonb not null,           -- {"withdraw":["identity","payout"],"receive_assignments":["identity","role_credential"]}
  document_types jsonb not null default '[]',   -- [{"type":"drivers_license","expires":true,"required_for":["agent"]}]
  consent_version text not null default 'v1',
  retention_days int not null default 1825,
  review_notes text,
  enabled boolean not null default true,
  unique (country, role, subject_type)
);
alter table verification_policies enable row level security;
create policy verification_policies_read on verification_policies for select using (auth.uid() is not null);

-- ---- Cases -----------------------------------------------------------------------------------------------------------------------
create table if not exists verification_cases (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('TES-V-' || lpad(nextval('verification_case_seq')::text, 6, '0')),
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('buyer','seller','sourcer','agent')),
  subject_type text not null default 'individual' check (subject_type in ('individual','business')),
  country text not null references countries(iso2),
  stage text not null default 'draft' check (stage in ('draft','submitted','automated_pending','manual_review','info_requested','verified','rejected','suspended')),
  risk_level text not null default 'low' check (risk_level in ('low','medium','high')),
  escalated boolean not null default false,
  provider text,
  provider_job_ref text,
  consent_version text,
  consent_at timestamptz,
  reviewer_id uuid references profiles(id),
  decision_note text,
  rejection_reason text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists verification_cases_one_open on verification_cases(user_id, role, subject_type) where stage not in ('rejected');
create index if not exists verification_cases_stage_idx on verification_cases(stage, submitted_at);

create table if not exists verification_checks (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references verification_cases(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  check_type text not null check (check_type in ('contact','identity','business','aml','role_credential','payout')),
  status text not null default 'not_started' check (status in ('not_started','pending','passed','failed','needs_review','expired')),
  provider text,                  -- 'smile_id', 'manual', 'paystack', ...
  provider_ref text,
  result_summary jsonb not null default '{}',     -- outcome only (no raw identifiers)
  decided_by uuid references profiles(id),
  completed_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, check_type)
);
create index if not exists verification_checks_user_idx on verification_checks(user_id, check_type, status);
-- Raw identifiers must never reach this table, even by a mistaken integration.
create or replace function verification_checks_no_raw_ids() returns trigger language plpgsql as $$
begin
  if new.result_summary ?| array['nin','bvn','id_number','national_id','passport_number','document_number','selfie','face','biometric','biometrics','template'] then
    raise exception 'Raw identifiers and biometric data must not be stored in verification results.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger verification_checks_no_raw_ids_trg before insert or update on verification_checks for each row execute function verification_checks_no_raw_ids();

create table if not exists verification_documents (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references verification_cases(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  doc_type text not null check (doc_type in ('national_id','passport','drivers_license','proof_of_address','business_registration','tax_certificate','ownership_evidence','vehicle_registration','vehicle_insurance','commercial_transport_license','safety_check','permit','other')),
  storage_path text not null,
  status text not null default 'uploaded' check (status in ('uploaded','accepted','rejected','expired')),
  rejected_reason text,
  issued_at date,
  expires_at date,
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  uploaded_at timestamptz not null default now(),
  check (storage_path like user_id::text || '/%')
);
create index if not exists verification_documents_case_idx on verification_documents(case_id);
create index if not exists verification_documents_expiry_idx on verification_documents(expires_at) where status = 'accepted';

create table if not exists verification_case_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references verification_cases(id) on delete cascade,
  actor_id uuid references profiles(id),
  kind text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists verification_case_events_idx on verification_case_events(case_id, created_at);
create trigger verification_case_events_append_only before update or delete on verification_case_events for each row execute function block_ledger_mutation();

-- Inbound provider callbacks: one row per delivered event so replays are ignored and spoofed ones are visible.
create table if not exists verification_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  signature_valid boolean not null,
  payload_hash text not null,
  outcome text not null,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- Businesses and the people authorised to act for them.
create table if not exists businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  legal_name text not null check (char_length(trim(legal_name)) >= 2),
  registration_country text not null references countries(iso2),
  registration_number text,
  tax_id_last4 text check (tax_id_last4 is null or char_length(tax_id_last4) <= 4),
  address jsonb not null default '{}',
  status text not null default 'draft' check (status in ('draft','submitted','verified','rejected','suspended')),
  created_at timestamptz not null default now()
);
create table if not exists business_representatives (
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  is_owner boolean not null default false,
  authorization_document uuid references verification_documents(id),
  primary key (business_id, user_id)
);
create table if not exists transporter_vehicles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles(id) on delete cascade,
  vehicle_type text not null check (vehicle_type in ('bicycle','bike','car','van','truck')),
  plate text not null,
  capacity_kg int check (capacity_kg is null or capacity_kg > 0),
  ownership text not null check (ownership in ('owned','authorized')),
  status text not null default 'pending' check (status in ('pending','verified','rejected','expired')),
  created_at timestamptz not null default now(),
  unique (owner_id, plate)
);

alter table verification_cases enable row level security; alter table verification_checks enable row level security; alter table verification_documents enable row level security;
alter table verification_case_events enable row level security; alter table verification_provider_events enable row level security;
alter table businesses enable row level security; alter table business_representatives enable row level security; alter table transporter_vehicles enable row level security;
create policy verification_cases_own on verification_cases for select using (user_id = auth.uid());
create policy verification_checks_own on verification_checks for select using (user_id = auth.uid());
create policy verification_documents_own on verification_documents for select using (user_id = auth.uid());
create policy verification_events_own on verification_case_events for select using (exists (select 1 from verification_cases c where c.id = case_id and c.user_id = auth.uid()) and kind in ('submitted','info_requested','verified','rejected','suspended'));
create policy businesses_owner on businesses for select using (owner_id = auth.uid() or exists (select 1 from business_representatives r where r.business_id = id and r.user_id = auth.uid()));
create policy business_reps_own on business_representatives for select using (user_id = auth.uid() or exists (select 1 from businesses b where b.id = business_id and b.owner_id = auth.uid()));
create policy vehicles_owner on transporter_vehicles for select using (owner_id = auth.uid());
-- Reviewers get data only through the review functions below (minimal fields, access logged); no table-level reviewer reads.

-- Private bucket for uploaded documents. A person can add to and read their own folder; nothing can be overwritten or deleted by them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('verification-docs', 'verification-docs', false, 10485760, array['image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;
create policy verification_docs_owner_insert on storage.objects for insert with check (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy verification_docs_owner_read on storage.objects for select using (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---- Seed policies (editable by operations through migrations / SQL; no code change needed to adjust) ---------------------------------
insert into verification_policies (country, role, subject_type, required_checks, capabilities, document_types, consent_version) values
 ('NG','buyer','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"],"note":"Needed for withdrawals and higher limits, not to sign up"}]','{"withdraw":["identity","payout"],"high_value_transactions":["identity"]}','[{"type":"national_id"},{"type":"passport"},{"type":"drivers_license","expires":true}]','ng-v1'),
 ('NG','seller','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"payout"}]','{"withdraw":["identity","payout"],"list_regulated_goods":["identity","role_credential"]}','[{"type":"national_id"},{"type":"passport"},{"type":"proof_of_address"},{"type":"permit","expires":true}]','ng-v1'),
 ('NG','seller','business','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"business","providers":["smile_id"],"note":"CAC registration lookup through an authorised provider"},{"check":"payout"}]','{"withdraw":["identity","business","payout"],"high_value_transactions":["identity","business"]}','[{"type":"business_registration"},{"type":"tax_certificate"},{"type":"ownership_evidence"},{"type":"proof_of_address"},{"type":"permit","expires":true}]','ng-v1'),
 ('NG','sourcer','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"payout"}]','{"withdraw":["identity","payout"],"accept_sourcing_requests":["identity"]}','[{"type":"national_id"},{"type":"passport"},{"type":"proof_of_address"}]','ng-v1'),
 ('NG','agent','individual','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"aml","providers":["screening_provider"],"note":"Sanctions and PEP screening where required"},{"check":"role_credential"},{"check":"payout"}]','{"withdraw":["identity","payout"],"receive_assignments":["identity","role_credential"],"high_value_transport":["identity","role_credential","aml"]}','[{"type":"drivers_license","expires":true,"required":true},{"type":"vehicle_registration","expires":true,"required":true},{"type":"vehicle_insurance","expires":true},{"type":"commercial_transport_license","expires":true},{"type":"safety_check","expires":true},{"type":"proof_of_address"}]','ng-v1'),
 ('NG','agent','business','[{"check":"contact"},{"check":"identity","providers":["smile_id"]},{"check":"business","providers":["smile_id"]},{"check":"role_credential"},{"check":"payout"}]','{"withdraw":["identity","business","payout"],"receive_assignments":["identity","business","role_credential"]}','[{"type":"business_registration"},{"type":"vehicle_registration","expires":true},{"type":"vehicle_insurance","expires":true},{"type":"commercial_transport_license","expires":true}]','ng-v1')
on conflict do nothing;

-- ---- Helpers ---------------------------------------------------------------------------------------------------------------------
create or replace function _vcase_event(p_case uuid, p_kind text, p_detail jsonb default '{}') returns void language sql security definer set search_path = public as $$
  insert into verification_case_events (case_id, actor_id, kind, detail) values (p_case, auth.uid(), p_kind, coalesce(p_detail, '{}'))
$$;
revoke all on function _vcase_event(uuid, text, jsonb) from public, anon, authenticated;

-- Each kind of verification, separately. The newest passed, unexpired result per kind counts.
create or replace function verification_summary(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'account_created', true,
    'contact_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'contact' and status = 'passed' and (expires_at is null or expires_at > now())),
    'identity_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'identity' and status = 'passed' and (expires_at is null or expires_at > now())),
    'business_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'business' and status = 'passed' and (expires_at is null or expires_at > now())),
    'aml_screened', exists (select 1 from verification_checks where user_id = p_user and check_type = 'aml' and status = 'passed' and (expires_at is null or expires_at > now())),
    'role_credentials_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'role_credential' and status = 'passed' and (expires_at is null or expires_at > now())),
    'payout_verified', exists (select 1 from verification_checks where user_id = p_user and check_type = 'payout' and status = 'passed' and (expires_at is null or expires_at > now())))
$$;
revoke all on function verification_summary(uuid) from public, anon;
grant execute on function verification_summary(uuid) to service_role;

create or replace function my_verification() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  return jsonb_build_object('summary', verification_summary(auth.uid()),
    'cases', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'ref', c.ref, 'role', c.role, 'subject_type', c.subject_type, 'country', c.country, 'stage', c.stage, 'submitted_at', c.submitted_at, 'decided_at', c.decided_at, 'rejection_reason', c.rejection_reason,
      'checks', (select coalesce(jsonb_agg(jsonb_build_object('check_type', k.check_type, 'status', k.status, 'expires_at', k.expires_at)), '[]') from verification_checks k where k.case_id = c.id),
      'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'doc_type', d.doc_type, 'status', d.status, 'expires_at', d.expires_at, 'rejected_reason', d.rejected_reason)), '[]') from verification_documents d where d.case_id = c.id)) order by c.created_at desc), '[]') from verification_cases c where c.user_id = auth.uid()));
end $$;
grant execute on function my_verification() to authenticated;

-- Who may do what. Table-driven so countries differ without code changes. Returns the reasons when not allowed.
create or replace function capability_check(p_user uuid, p_capability text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_role text; v_country text; v_req jsonb; v_sum jsonb; v_missing text[] := '{}'; k text; v_subject text;
begin
  select case p.role when 'agent' then 'agent' else p.role::text end, coalesce(p.country, 'NG') into v_role, v_country from profiles p where p.id = p_user;
  if v_role is null then return jsonb_build_object('allowed', false, 'missing', array['account']); end if;
  v_sum := verification_summary(p_user);
  -- Use the person's own business case if they have one, otherwise the individual policy.
  select vp.capabilities into v_req from verification_policies vp where vp.country = v_country and vp.role = v_role and vp.enabled
    and vp.subject_type = coalesce((select c.subject_type from verification_cases c where c.user_id = p_user and c.role = v_role and c.stage <> 'rejected' order by c.created_at desc limit 1), 'individual');
  if v_req is null then select vp.capabilities into v_req from verification_policies vp where vp.country = v_country and vp.role = v_role and vp.subject_type = 'individual'; end if;
  if v_req is null or not (v_req ? p_capability) then
    -- No policy for this country/capability: money-out and assignments stay locked by default.
    if p_capability in ('withdraw','receive_assignments') then return jsonb_build_object('allowed', false, 'missing', array['policy_not_configured']); end if;
    return jsonb_build_object('allowed', true, 'missing', '{}'::text[]);
  end if;
  for k in select jsonb_array_elements_text(v_req->p_capability) loop
    if not coalesce((v_sum->>(case k when 'identity' then 'identity_verified' when 'business' then 'business_verified' when 'aml' then 'aml_screened' when 'role_credential' then 'role_credentials_verified' when 'payout' then 'payout_verified' when 'contact' then 'contact_verified' else k end))::boolean, false) then v_missing := v_missing || k::text; end if;
  end loop;
  return jsonb_build_object('allowed', cardinality(v_missing) = 0, 'missing', v_missing);
end $$;
revoke all on function capability_check(uuid, text) from public, anon;
grant execute on function capability_check(uuid, text) to service_role, authenticated;
create or replace function my_capability(p_capability text) returns jsonb language sql stable security definer set search_path = public as $$ select capability_check(auth.uid(), p_capability) $$;
grant execute on function my_capability(text) to authenticated;

-- ---- The person's side ---------------------------------------------------------------------------------------------------------------
create or replace function verification_start_case(p_role text, p_subject_type text, p_country text, p_consent_version text) returns verification_cases language plpgsql security definer set search_path = public as $$
declare v_c verification_cases; v_pol verification_policies; v_actual text;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  select case role when 'agent' then 'agent' else role::text end into v_actual from profiles where id = auth.uid();
  if p_role <> v_actual then raise exception 'You can only verify for the role your account has.'; end if;
  select * into v_pol from verification_policies where country = p_country and role = p_role and subject_type = p_subject_type and enabled;
  if not found then raise exception 'Verification for this country and role is not available yet.' using errcode = 'no_data_found'; end if;
  if p_consent_version is distinct from v_pol.consent_version then raise exception 'Please read and accept the current consent notice.'; end if;
  select * into v_c from verification_cases where user_id = auth.uid() and role = p_role and subject_type = p_subject_type and stage <> 'rejected';
  if found then return v_c; end if;
  insert into verification_cases (user_id, role, subject_type, country, consent_version, consent_at) values (auth.uid(), p_role, p_subject_type, p_country, p_consent_version, now()) returning * into v_c;
  insert into verification_checks (case_id, user_id, check_type, status) select v_c.id, auth.uid(), (j->>'check'), 'not_started' from jsonb_array_elements(v_pol.required_checks) j;
  perform _vcase_event(v_c.id, 'started', jsonb_build_object('consent_version', p_consent_version));
  return v_c;
end $$;
grant execute on function verification_start_case(text, text, text, text) to authenticated;

create or replace function verification_add_document(p_case uuid, p_doc_type text, p_path text, p_issued date, p_expires date) returns uuid language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_id uuid;
begin
  select * into c from verification_cases where id = p_case and user_id = auth.uid();
  if not found then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if c.stage not in ('draft','info_requested') then raise exception 'Documents can only be added while the case is a draft or more information was requested.' using errcode = 'check_violation'; end if;
  if p_path not like auth.uid()::text || '/%' then raise exception 'Upload documents to your own folder.' using errcode = 'insufficient_privilege'; end if;
  if p_expires is not null and p_expires <= current_date then raise exception 'That document has already expired.' using errcode = 'check_violation'; end if;
  insert into verification_documents (case_id, user_id, doc_type, storage_path, issued_at, expires_at) values (p_case, auth.uid(), p_doc_type, p_path, p_issued, p_expires) returning id into v_id;
  perform _vcase_event(p_case, 'document_added', jsonb_build_object('doc_type', p_doc_type));
  return v_id;
end $$;
grant execute on function verification_add_document(uuid, text, text, date, date) to authenticated;

create or replace function verification_submit_case(p_case uuid) returns void language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_pol verification_policies; r jsonb; v_missing text[] := '{}';
begin
  select * into c from verification_cases where id = p_case and user_id = auth.uid() for update;
  if not found then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if c.stage not in ('draft','info_requested') then raise exception 'This case was already submitted.' using errcode = 'check_violation'; end if;
  select * into v_pol from verification_policies where country = c.country and role = c.role and subject_type = c.subject_type;
  for r in select * from jsonb_array_elements(v_pol.document_types) loop
    if coalesce((r->>'required')::boolean, false) and not exists (select 1 from verification_documents d where d.case_id = p_case and d.doc_type = r->>'type' and d.status in ('uploaded','accepted')) then v_missing := v_missing || (r->>'type'); end if;
  end loop;
  if cardinality(v_missing) > 0 then raise exception 'Missing required documents: %.', array_to_string(v_missing, ', ') using errcode = 'check_violation'; end if;
  update verification_cases set stage = 'submitted', submitted_at = now(), updated_at = now() where id = p_case;
  update verification_checks set status = 'pending', updated_at = now() where case_id = p_case and status in ('not_started') and check_type <> 'contact';
  perform _vcase_event(p_case, 'submitted');
end $$;
grant execute on function verification_submit_case(uuid) to authenticated;

-- ---- Provider callbacks (server only) ---------------------------------------------------------------------------------------------------
-- The Edge Function verifies the provider's signature, then calls this. A call with signature_valid = false is recorded and ignored.
create or replace function verification_apply_provider_result(p_provider text, p_event_id text, p_signature_valid boolean, p_payload_hash text, p_case uuid, p_check text, p_status text, p_provider_ref text, p_summary jsonb, p_expires timestamptz)
returns text language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_row verification_checks;
begin
  begin
    insert into verification_provider_events (provider, event_id, signature_valid, payload_hash, outcome) values (p_provider, p_event_id, p_signature_valid, p_payload_hash, case when p_signature_valid then 'received' else 'rejected_bad_signature' end);
  exception when unique_violation then return 'duplicate_ignored';
  end;
  if not p_signature_valid then return 'rejected_bad_signature'; end if;
  if p_status not in ('passed','failed','needs_review','pending') then raise exception 'Unknown status.'; end if;
  select * into c from verification_cases where id = p_case for update;
  if not found then return 'unknown_case'; end if;
  select * into v_row from verification_checks where case_id = p_case and check_type = p_check for update;
  if not found then return 'unknown_check'; end if;
  update verification_checks set status = p_status, provider = p_provider, provider_ref = p_provider_ref, result_summary = coalesce(p_summary, '{}'), completed_at = case when p_status in ('passed','failed') then now() end,
    expires_at = case when p_status = 'passed' then p_expires end, updated_at = now() where id = v_row.id;
  insert into verification_case_events (case_id, kind, detail) values (p_case, 'provider_result', jsonb_build_object('provider', p_provider, 'check', p_check, 'status', p_status));
  -- A failed or doubtful result is never an approval: it routes the case to a person.
  if p_status in ('failed','needs_review') and c.stage in ('submitted','automated_pending') then update verification_cases set stage = 'manual_review', updated_at = now() where id = p_case;
  elsif c.stage = 'submitted' then update verification_cases set stage = 'automated_pending', provider = p_provider, updated_at = now() where id = p_case; end if;
  return 'applied';
end $$;
revoke all on function verification_apply_provider_result(text, text, boolean, text, uuid, text, text, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function verification_apply_provider_result(text, text, boolean, text, uuid, text, text, text, jsonb, timestamptz) to service_role;

-- ---- Reviewers -----------------------------------------------------------------------------------------------------------------------------
-- Minimal fields: reference, first name and country, stage, what is pending. No identifiers, no document paths.
create or replace function verification_review_queue(p_stage text default 'manual_review', p_limit int default 50, p_offset int default 0)
returns table (id uuid, ref text, role text, subject_type text, country text, stage text, risk_level text, escalated boolean, submitted_at timestamptz, first_name text, pending_checks int, failed_checks int, docs_expiring_30d int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['verification_reviewer']);
  return query select c.id, c.ref, c.role, c.subject_type, c.country, c.stage, c.risk_level, c.escalated, c.submitted_at, split_part(p.display_name, ' ', 1),
    (select count(*)::int from verification_checks k where k.case_id = c.id and k.status in ('pending','needs_review')),
    (select count(*)::int from verification_checks k where k.case_id = c.id and k.status = 'failed'),
    (select count(*)::int from verification_documents d where d.case_id = c.id and d.status = 'accepted' and d.expires_at < current_date + 30)
   from verification_cases c join profiles p on p.id = c.user_id
   where case p_stage when 'all' then true when 'expiring' then exists (select 1 from verification_documents d where d.case_id = c.id and d.status = 'accepted' and d.expires_at < current_date + 30) when 'escalated' then c.escalated else c.stage = p_stage end
   order by c.risk_level desc, c.submitted_at nulls last limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
grant execute on function verification_review_queue(text, int, int) to authenticated;

create or replace function verification_review_case(p_case uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_name text;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into c from verification_cases where id = p_case;
  if not found then raise exception 'Case not found.'; end if;
  if c.user_id = auth.uid() then raise exception 'You can''t review your own verification.' using errcode = 'insufficient_privilege'; end if;
  perform log_sensitive_access('view_identity', 'verification_case', p_case, null, 'Verification review');
  select display_name into v_name from profiles where id = c.user_id;
  return jsonb_build_object('case', jsonb_build_object('id', c.id, 'ref', c.ref, 'role', c.role, 'subject_type', c.subject_type, 'country', c.country, 'stage', c.stage, 'risk_level', c.risk_level, 'escalated', c.escalated, 'submitted_at', c.submitted_at, 'decision_note', c.decision_note, 'consent_version', c.consent_version, 'consent_at', c.consent_at),
    'name', v_name,
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('check_type', k.check_type, 'status', k.status, 'provider', k.provider, 'provider_ref', k.provider_ref, 'summary', k.result_summary, 'completed_at', k.completed_at, 'expires_at', k.expires_at)), '[]') from verification_checks k where k.case_id = p_case),
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'doc_type', d.doc_type, 'status', d.status, 'issued_at', d.issued_at, 'expires_at', d.expires_at, 'rejected_reason', d.rejected_reason)), '[]') from verification_documents d where d.case_id = p_case),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'detail', e.detail, 'actor_id', e.actor_id, 'created_at', e.created_at) order by e.created_at), '[]') from verification_case_events e where e.case_id = p_case));
end $$;
grant execute on function verification_review_case(uuid) to authenticated;

-- Reviewer rules: no self-review; AML can only come from a provider; identity can be set by hand only when the provider asked for a person to look.
create or replace function verification_set_check(p_case uuid, p_check text, p_status text, p_note text, p_expires timestamptz default null) returns void language plpgsql security definer set search_path = public as $$
declare c verification_cases; k verification_checks;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into c from verification_cases where id = p_case for update;
  if not found then raise exception 'Case not found.'; end if;
  if c.user_id = auth.uid() then raise exception 'You can''t review your own verification.' using errcode = 'insufficient_privilege'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  select * into k from verification_checks where case_id = p_case and check_type = p_check for update;
  if not found then raise exception 'This case has no % check.', p_check; end if;
  if p_status not in ('passed','failed','needs_review') then raise exception 'Choose passed, failed or needs_review.'; end if;
  if p_check = 'aml' and p_status = 'passed' then raise exception 'Sanctions and PEP screening can only be passed by the screening provider.' using errcode = 'insufficient_privilege'; end if;
  if p_check = 'identity' and p_status = 'passed' and k.status <> 'needs_review' then raise exception 'Identity can be confirmed by hand only after the provider asked for a manual review.' using errcode = 'insufficient_privilege'; end if;
  if p_check = 'contact' and p_status = 'passed' then raise exception 'Contact details are verified by the code sent to the person, not by a reviewer.' using errcode = 'insufficient_privilege'; end if;
  update verification_checks set status = p_status, provider = coalesce(provider, 'manual'), decided_by = auth.uid(), completed_at = now(), expires_at = case when p_status = 'passed' then p_expires end, result_summary = result_summary || jsonb_build_object('manual_note', p_note), updated_at = now() where id = k.id;
  perform _vcase_event(p_case, 'check_set', jsonb_build_object('check', p_check, 'status', p_status, 'note', p_note));
end $$;
grant execute on function verification_set_check(uuid, text, text, text, timestamptz) to authenticated;

create or replace function verification_review_document(p_doc uuid, p_accept boolean, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare d verification_documents;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into d from verification_documents where id = p_doc for update;
  if not found then raise exception 'Document not found.'; end if;
  if d.user_id = auth.uid() then raise exception 'You can''t review your own documents.' using errcode = 'insufficient_privilege'; end if;
  if not p_accept and char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why the document is rejected.'; end if;
  update verification_documents set status = case when p_accept then 'accepted' else 'rejected' end, rejected_reason = case when p_accept then null else p_reason end, reviewed_by = auth.uid(), reviewed_at = now() where id = p_doc;
  perform _vcase_event(d.case_id, 'document_reviewed', jsonb_build_object('doc', p_doc, 'accepted', p_accept));
end $$;
grant execute on function verification_review_document(uuid, boolean, text) to authenticated;

create or replace function verification_decide(p_case uuid, p_decision text, p_note text, p_reason text default null) returns void language plpgsql security definer set search_path = public as $$
declare c verification_cases; v_pol verification_policies; r jsonb; v_missing text[] := '{}'; v_status verification_status;
begin
  perform assert_staff(array['verification_reviewer']);
  select * into c from verification_cases where id = p_case for update;
  if not found then raise exception 'Case not found.'; end if;
  if c.user_id = auth.uid() then raise exception 'You can''t review your own verification.' using errcode = 'insufficient_privilege'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A review note is required.'; end if;
  if p_decision = 'approve' then
    if c.stage not in ('submitted','automated_pending','manual_review') then raise exception 'A % case can''t be approved.', c.stage using errcode = 'check_violation'; end if;
    select * into v_pol from verification_policies where country = c.country and role = c.role and subject_type = c.subject_type;
    -- Every non-contact check the policy asks for (except payout, which is approved separately) must already have passed.
    for r in select * from jsonb_array_elements(v_pol.required_checks) loop
      if (r->>'check') not in ('contact','payout') and not exists (select 1 from verification_checks k where k.case_id = p_case and k.check_type = r->>'check' and k.status = 'passed') then v_missing := v_missing || (r->>'check'); end if;
    end loop;
    if cardinality(v_missing) > 0 then raise exception 'Can''t approve: these checks have not passed: %.', array_to_string(v_missing, ', ') using errcode = 'check_violation'; end if;
    if exists (select 1 from verification_documents d where d.case_id = p_case and d.status = 'uploaded' and d.doc_type in ('drivers_license','vehicle_registration','business_registration')) then raise exception 'Review the key documents first.' using errcode = 'check_violation'; end if;
    update verification_cases set stage = 'verified', reviewer_id = auth.uid(), decision_note = p_note, decided_at = now(), updated_at = now() where id = p_case;
    update profiles set verification_status = 'verified' where id = c.user_id;
    if c.role = 'seller' then update seller_profiles set verification_status = 'verified' where user_id = c.user_id;
    elsif c.role = 'agent' then update agent_profiles set verification_status = 'verified' where user_id = c.user_id; end if;
    perform _notify(c.user_id, 'verification_verified', 'You are verified', 'Your ' || c.role || ' verification was approved.');
  elsif p_decision = 'reject' then
    if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give the person a reason they can act on.'; end if;
    update verification_cases set stage = 'rejected', reviewer_id = auth.uid(), decision_note = p_note, rejection_reason = p_reason, decided_at = now(), updated_at = now() where id = p_case;
    update profiles set verification_status = 'unverified' where id = c.user_id;
    perform _notify(c.user_id, 'verification_rejected', 'Verification was not approved', p_reason);
  elsif p_decision = 'request_info' then
    if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say what you need.'; end if;
    update verification_cases set stage = 'info_requested', reviewer_id = auth.uid(), decision_note = p_note, updated_at = now() where id = p_case;
    perform _notify(c.user_id, 'verification_info', 'We need more information', p_reason);
  elsif p_decision = 'escalate' then
    update verification_cases set escalated = true, stage = case when stage in ('submitted','automated_pending') then 'manual_review' else stage end, risk_level = 'high', updated_at = now() where id = p_case;
  elsif p_decision = 'suspend' then
    update verification_cases set stage = 'suspended', reviewer_id = auth.uid(), decision_note = p_note, decided_at = now(), updated_at = now() where id = p_case;
    update profiles set verification_status = 'pending' where id = c.user_id;
    perform _notify(c.user_id, 'verification_suspended', 'Your verification is under review', 'Some account capabilities are paused while we review it.');
  else raise exception 'Unknown decision.'; end if;
  perform _vcase_event(p_case, case p_decision when 'approve' then 'verified' when 'reject' then 'rejected' when 'request_info' then 'info_requested' when 'suspend' then 'suspended' else p_decision end, jsonb_build_object('note', p_note, 'reason', p_reason));
  insert into audit_log (actor_user_id, action, entity_type, entity_id, metadata) values (auth.uid(), 'VERIFICATION_' || upper(p_decision), 'verification_case', p_case, jsonb_build_object('note', p_note));
end $$;
grant execute on function verification_decide(uuid, text, text, text) to authenticated;

-- Expiry: documents and checks that have lapsed stop counting, and the person is told. Run daily (see supabase/README.md).
create or replace function verification_expire_and_remind() returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_exp int := 0; v_rem int := 0;
begin
  for r in select d.id, d.case_id, d.user_id, d.doc_type from verification_documents d where d.status = 'accepted' and d.expires_at < current_date loop
    update verification_documents set status = 'expired' where id = r.id;
    update verification_checks set status = 'expired', updated_at = now() where case_id = r.case_id and check_type = 'role_credential' and status = 'passed';
    update verification_cases set stage = 'info_requested', updated_at = now() where id = r.case_id and stage = 'verified';
    insert into verification_case_events (case_id, kind, detail) values (r.case_id, 'document_expired', jsonb_build_object('doc_type', r.doc_type));
    perform _notify(r.user_id, 'verification_expired', 'A document has expired', 'Upload a renewed ' || replace(r.doc_type, '_', ' ') || ' to keep your capabilities.');
    v_exp := v_exp + 1;
  end loop;
  update verification_checks set status = 'expired', updated_at = now() where status = 'passed' and expires_at < now();
  for r in select d.id, d.user_id, d.doc_type, d.expires_at from verification_documents d where d.status = 'accepted' and d.expires_at between current_date and current_date + 30
     and not exists (select 1 from notifications n where n.user_id = d.user_id and n.event_type = 'verification_expiring' and n.body like '%' || d.id::text || '%' and n.created_at > now() - interval '25 days') loop
    perform _notify(r.user_id, 'verification_expiring', 'A document expires soon', 'Your ' || replace(r.doc_type, '_', ' ') || ' expires on ' || r.expires_at || '. Renew it to avoid interruption. (ref ' || r.id::text || ')');
    v_rem := v_rem + 1;
  end loop;
  return jsonb_build_object('expired', v_exp, 'reminded', v_rem);
end $$;
revoke all on function verification_expire_and_remind() from public, anon, authenticated;
grant execute on function verification_expire_and_remind() to service_role;

-- Verified people's contact confirmation comes from Auth: a trigger records email/phone confirmation as a passed contact check.
create or replace function verification_note_contact(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update verification_checks set status = 'passed', provider = 'supabase_auth', completed_at = now(), updated_at = now() where user_id = p_user and check_type = 'contact' and status <> 'passed';
end $$;
revoke all on function verification_note_contact(uuid) from public, anon, authenticated;
grant execute on function verification_note_contact(uuid) to service_role;
