-- 0028: governance — Sourcer verification (operations review), Sourcer self-service profile, admin-published Sourcer
-- weights and category schemas, and an admin-readable audit trail. Spec §14–§16, §17–§19, §23, §51.
-- Rules are the SAME as supabase/functions/_shared/governance.ts (the browser previews what the database enforces).

-- (The 'rejected' / 'suspended' verification_status values are added in 0027, a separate file, so they're usable here.)

alter table sourcer_profiles
  add column if not exists verification_note text,          -- shown to the Sourcer (why rejected / suspended)
  add column if not exists application_note text,           -- what the Sourcer told operations when they applied
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references profiles(id);

-- A Sourcer can edit their own profile but can NEVER change their verification. Only security-definer functions (run as the table owner) may.
create or replace function sourcer_profile_guard() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.verification_status := 'unverified'; new.verification_note := null; new.application_note := null; new.submitted_at := null; new.reviewed_at := null; new.reviewed_by := null;
    elsif new.verification_status is distinct from old.verification_status or new.verification_note is distinct from old.verification_note
       or new.application_note is distinct from old.application_note or new.submitted_at is distinct from old.submitted_at
       or new.reviewed_at is distinct from old.reviewed_at or new.reviewed_by is distinct from old.reviewed_by then
      raise exception 'Only TES operations can change a Sourcer''s verification.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sourcer_profile_guard_trg on sourcer_profiles;
create trigger sourcer_profile_guard_trg before insert or update on sourcer_profiles for each row execute function sourcer_profile_guard();
-- Profile edits go through save_sourcer_profile (atomic with service areas); direct inserts are no longer needed from the client.
drop policy if exists sourcer_profiles_owner on sourcer_profiles;
create policy sourcer_profiles_owner on sourcer_profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Admins can read the audit trail (everyone else: no policy = no access).
drop policy if exists audit_admin_read on audit_log;
create policy audit_admin_read on audit_log for select using (exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));
create index if not exists audit_log_created_idx on audit_log(created_at desc);

-- ------------------------------------------------------------------ Sourcer self-service
create or replace function save_sourcer_profile(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_exists boolean; v_area jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'sourcer') then raise exception 'Only Sourcers have a Sourcer profile.'; end if;
  if length(trim(coalesce(p->>'displayName',''))) < 2 then raise exception 'Enter the name clients will see.'; end if;
  if jsonb_array_length(coalesce(p->'categories','[]')) = 0 then raise exception 'Choose at least one category you can buy.'; end if;
  if jsonb_array_length(coalesce(p->'languages','[]')) = 0 then raise exception 'Choose at least one language you can work in.'; end if;
  if jsonb_array_length(coalesce(p->'areas','[]')) = 0 then raise exception 'Add at least one market or area you buy in.'; end if;
  if exists (select 1 from jsonb_array_elements_text(p->'categories') c where c not in (select id from category_schemas where is_active)) then raise exception 'One of the chosen categories doesn''t exist.'; end if;
  select exists (select 1 from sourcer_profiles where user_id = v_uid) into v_exists;
  insert into sourcer_profiles(user_id, display_name, categories, languages, handling, is_available)
    values (v_uid, trim(p->>'displayName'), array(select jsonb_array_elements_text(p->'categories')), array(select jsonb_array_elements_text(p->'languages')),
            array(select jsonb_array_elements_text(coalesce(p->'handling','[]'))), coalesce((p->>'isAvailable')::boolean, true))
  on conflict (user_id) do update set display_name = excluded.display_name, categories = excluded.categories, languages = excluded.languages,
            handling = excluded.handling, is_available = excluded.is_available, updated_at = now();
  delete from sourcer_service_areas where sourcer_id = v_uid;
  for v_area in select * from jsonb_array_elements(p->'areas') loop
    insert into sourcer_service_areas(sourcer_id, country, state, lga, city, market_id, service_radius_km)
      values (v_uid, coalesce(v_area->>'country','NG'), v_area->>'state', nullif(v_area->>'lga',''), nullif(v_area->>'city',''), nullif(v_area->>'marketId',''), nullif(v_area->>'radiusKm','')::numeric)
      on conflict do nothing;
  end loop;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (v_uid, case when v_exists then 'SOURCER_PROFILE_UPDATED' else 'SOURCER_REGISTERED' end, 'sourcer', v_uid, jsonb_build_object('summary', trim(p->>'displayName') || case when v_exists then ' updated their profile' else ' registered as a Sourcer' end));
end $$;

create or replace function submit_sourcer_verification(p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_status text;
begin
  if length(trim(coalesce(p_note,''))) < 10 then raise exception 'Tell operations a little about your business (at least a sentence) so they can review it.'; end if;
  select verification_status::text into v_status from sourcer_profiles where user_id = v_uid for update;
  if v_status is null then raise exception 'Set up your Sourcer profile first.'; end if;
  if v_status not in ('unverified','rejected') then raise exception 'A Sourcer who is % can''t be submitted for review.', v_status; end if;
  update sourcer_profiles set verification_status = 'pending', application_note = trim(p_note), submitted_at = now(), verification_note = null where user_id = v_uid;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'SOURCER_SUBMITTED', 'sourcer', v_uid, jsonb_build_object('summary', 'Submitted for verification'));
end $$;

-- ------------------------------------------------------------------ Operations review (approve / reject / suspend / reinstate)
create or replace function admin_review_sourcer(p_user uuid, p_action text, p_note text) returns text language plpgsql security definer set search_path = public as $$
declare v_from text; v_to text; v_name text;
begin
  perform assert_platform_admin();
  if p_user = auth.uid() then raise exception 'You can''t review your own application.'; end if;
  select verification_status::text, display_name into v_from, v_name from sourcer_profiles where user_id = p_user for update;
  if v_from is null then raise exception 'Sourcer not found.'; end if;
  if p_action in ('reject','suspend') and length(trim(coalesce(p_note,''))) = 0 then raise exception 'Explain why — the Sourcer will see this.'; end if;
  v_to := case when p_action = 'approve' and v_from = 'pending' then 'verified'
               when p_action = 'reject' and v_from = 'pending' then 'rejected'
               when p_action = 'suspend' and v_from in ('verified','pending') then 'suspended'
               when p_action = 'reinstate' and v_from = 'suspended' then 'verified' end;
  if v_to is null then raise exception 'A Sourcer who is % can''t be %.', v_from, p_action || 'd'; end if;
  update sourcer_profiles set verification_status = v_to::verification_status, verification_note = nullif(trim(coalesce(p_note,'')),''), reviewed_at = now(), reviewed_by = auth.uid() where user_id = p_user;
  insert into notifications(user_id, event_type, title, body)
    values (p_user, 'order_status_change', 'Verification ' || p_action || 'd',
            case p_action when 'approve' then 'You''re verified. Clients can see the badge and you''ll rank higher for offers.' when 'reinstate' then 'Your account is reinstated and verified again.' else coalesce(p_note,'') end);
  insert into audit_log(actor_user_id, action, entity_type, entity_id, before_state, after_state)
    values (auth.uid(), 'SOURCER_' || upper(p_action || case p_action when 'approve' then 'D' when 'reject' then 'ED' when 'suspend' then 'ED' else 'D' end), 'sourcer', p_user,
            jsonb_build_object('status', v_from), jsonb_build_object('status', v_to, 'summary', v_name || ': ' || v_from || ' → ' || v_to || coalesce(' — ' || nullif(trim(p_note),''), '')));
  return v_to;
end $$;

-- ------------------------------------------------------------------ admin-published Sourcer weights + category schemas
create or replace function admin_publish_sourcer_weights(p jsonb, p_note text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; k text;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note),'') = '' then raise exception 'A note explaining the change is required.'; end if;
  foreach k in array array['availability','marketMatch','categoryMatch','proximity','acceptance','completion','rating','responseTime','languageMatch','verification','disputePenalty','workloadPenalty','recentFailurePenalty','proximityScaleKm','maxWorkload','offerTimeoutMinutes'] loop
    if p->k is null or jsonb_typeof(p->k) <> 'number' or (p->>k)::numeric < 0 then raise exception '% must be a non-negative number.', k; end if;
  end loop;
  if (p->>'offerTimeoutMinutes')::numeric < 1 then raise exception 'The offer timeout must be at least 1 minute.'; end if;
  update sourcer_dispatch_weight_configs set is_active = false where is_active;
  insert into sourcer_dispatch_weight_configs(weights, is_active, created_by, note) values (p, true, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (auth.uid(), 'SOURCER_WEIGHTS_PUBLISHED', 'sourcer_dispatch_config', v_id, jsonb_build_object('summary', 'Sourcer dispatch weights published — ' || p_note, 'weights', p));
  return v_id;
end $$;

create table if not exists category_schema_versions (
  id uuid primary key default gen_random_uuid(), category_id text not null, label text not null, fields jsonb not null,
  allow_custom_attributes boolean not null default true, note text not null, created_by uuid references profiles(id), created_at timestamptz not null default now()
);
create index if not exists category_schema_versions_cat_idx on category_schema_versions(category_id, created_at desc);
alter table category_schema_versions enable row level security;
create policy category_versions_admin_read on category_schema_versions for select using (exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

create or replace function admin_publish_category_schema(p jsonb, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_id text := p->>'id'; v_new boolean;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note),'') = '' then raise exception 'A note explaining the change is required.'; end if;
  if v_id is null or v_id !~ '^[a-z][a-z0-9_]{1,29}$' then raise exception 'The category id must be lowercase letters, digits or underscores, starting with a letter (2–30 characters).'; end if;
  if length(trim(coalesce(p->>'label',''))) = 0 then raise exception 'Give the category a name clients will see.'; end if;
  if jsonb_typeof(p->'fields') <> 'array' or jsonb_array_length(p->'fields') > 25 then raise exception 'A category can have at most 25 fields.'; end if;
  if (select count(distinct f->>'key') <> count(*) from jsonb_array_elements(p->'fields') f) then raise exception 'Field keys must be unique.'; end if;
  select not exists (select 1 from category_schemas where id = v_id) into v_new;
  insert into category_schemas(id, label, fields, allow_custom_attributes, is_active, updated_at)
    values (v_id, trim(p->>'label'), p->'fields', coalesce((p->>'allowCustomAttributes')::boolean, true), true, now())
  on conflict (id) do update set label = excluded.label, fields = excluded.fields, allow_custom_attributes = excluded.allow_custom_attributes, is_active = true, updated_at = now();
  insert into category_schema_versions(category_id, label, fields, allow_custom_attributes, note, created_by)
    values (v_id, trim(p->>'label'), p->'fields', coalesce((p->>'allowCustomAttributes')::boolean, true), p_note, auth.uid());
  insert into audit_log(actor_user_id, action, entity_type, after_state)
    values (auth.uid(), 'CATEGORY_SCHEMA_PUBLISHED', 'category_schema', jsonb_build_object('summary', case when v_new then 'New category "' else 'Category "' end || trim(p->>'label') || '" published — ' || p_note, 'category', v_id));
end $$;
-- (The full field-by-field rules — dependencies, option uniqueness — are enforced by the admin screen and the Edge Function copy of governance.ts; the database keeps the structural guarantees.)

revoke all on function save_sourcer_profile(jsonb), submit_sourcer_verification(text), admin_review_sourcer(uuid, text, text), admin_publish_sourcer_weights(jsonb, text), admin_publish_category_schema(jsonb, text) from public, anon;
grant execute on function save_sourcer_profile(jsonb), submit_sourcer_verification(text), admin_review_sourcer(uuid, text, text), admin_publish_sourcer_weights(jsonb, text), admin_publish_category_schema(jsonb, text) to authenticated;
