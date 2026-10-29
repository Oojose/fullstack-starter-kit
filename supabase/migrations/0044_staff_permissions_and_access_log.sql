-- 0044: named staff roles (least privilege + separation of duties), a protected log of access to sensitive records,
-- transaction-party lookup that works for every kind of transaction, and versioned adjudication terms.

-- ---- Staff roles -----------------------------------------------------------------------------------------------
-- A platform administrator can grant roles to OTHER people. Nobody can grant themselves a role, and holding a role in one
-- area gives no authority in another (e.g. a mediator cannot execute payments, a finance operator cannot rewrite a decision).
create table if not exists staff_members (
  user_id uuid primary key references profiles(id) on delete cascade,
  roles text[] not null default '{}',
  active boolean not null default true,
  granted_by uuid references profiles(id),
  granted_at timestamptz not null default now(),
  note text,
  check (roles <@ array['support_agent','support_lead','dispute_mediator','finance_operator','verification_reviewer','jury_coordinator','logistics_operator'])
);
alter table staff_members enable row level security;
create policy staff_members_read_own on staff_members for select using (user_id = auth.uid());
create policy staff_members_read_admin on staff_members for select using (caller_is_platform_admin());
-- No write policies: grants go through admin_set_staff_roles().

create or replace function staff_has_role(p_role text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select active and p_role = any(roles) from staff_members where user_id = auth.uid()), false)
$$;
create or replace function staff_has_any_role(p_roles text[]) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select active and roles && p_roles from staff_members where user_id = auth.uid()), false)
$$;
create or replace function assert_staff(p_roles text[]) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not staff_has_any_role(p_roles) then
    raise exception 'This action needs one of these staff roles: %.', array_to_string(p_roles, ', ') using errcode = 'insufficient_privilege';
  end if;
end $$;

create or replace function admin_set_staff_roles(p_user uuid, p_roles text[], p_active boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform assert_platform_admin();
  if p_user = auth.uid() then raise exception 'You can''t change your own staff roles.' using errcode = 'insufficient_privilege'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'Person not found.'; end if;
  select to_jsonb(s) into v_before from staff_members s where user_id = p_user;
  insert into staff_members (user_id, roles, active, granted_by, note) values (p_user, coalesce(p_roles, '{}'), p_active, auth.uid(), p_note)
  on conflict (user_id) do update set roles = excluded.roles, active = excluded.active, granted_by = auth.uid(), granted_at = now(), note = excluded.note;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, before_state, after_state, metadata)
  values (auth.uid(), 'STAFF_ROLES_SET', 'staff_member', p_user, v_before, jsonb_build_object('roles', p_roles, 'active', p_active), jsonb_build_object('note', p_note));
end $$;

create or replace function admin_list_staff() returns table (user_id uuid, name text, email text, roles text[], active boolean, granted_at timestamptz, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query select s.user_id, p.display_name, p.email, s.roles, s.active, s.granted_at, s.note from staff_members s join profiles p on p.id = s.user_id order by p.display_name;
end $$;

create or replace function my_staff_roles() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((select case when active then roles else '{}' end from staff_members where user_id = auth.uid()), '{}')
$$;

-- ---- Protected log of access to sensitive records --------------------------------------------------------------
create table if not exists sensitive_access_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references profiles(id),
  action text not null check (action in ('view_chat','view_evidence','view_identity','export','view_location','view_case_bundle')),
  subject_type text not null,
  subject_id uuid,
  dispute_id uuid,
  purpose text not null check (char_length(trim(purpose)) >= 3),
  created_at timestamptz not null default now()
);
create index if not exists sensitive_access_actor_idx on sensitive_access_log(actor_id, created_at desc);
create index if not exists sensitive_access_subject_idx on sensitive_access_log(subject_type, subject_id);
create trigger sensitive_access_append_only before update or delete on sensitive_access_log for each row execute function block_ledger_mutation();
alter table sensitive_access_log enable row level security;
create policy sensitive_access_admin_read on sensitive_access_log for select using (caller_is_platform_admin());
-- Writers: log_sensitive_access() only.
create or replace function log_sensitive_access(p_action text, p_subject_type text, p_subject_id uuid, p_dispute uuid, p_purpose text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into sensitive_access_log (actor_id, action, subject_type, subject_id, dispute_id, purpose) values (auth.uid(), p_action, p_subject_type, p_subject_id, p_dispute, p_purpose);
end $$;
revoke all on function log_sensitive_access(text, text, uuid, uuid, text) from public, anon, authenticated;

-- ---- Notifications helper (server side only) -------------------------------------------------------------------
create or replace function _notify(p_user uuid, p_event text, p_title text, p_body text) returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, event_type, title, body) select p_user, p_event, p_title, p_body where p_user is not null
$$;
revoke all on function _notify(uuid, text, text, text) from public, anon, authenticated;

-- ---- Who takes part in a transaction ---------------------------------------------------------------------------
-- One lookup for every kind of transaction, so support, disputes, jury and reporting do not assume a fixed set of roles.
-- Roles are transaction-specific names; 'transporter' is the person stored as agent_id on an order.
create or replace function transaction_party_list(p_type text, p_id uuid) returns table (user_id uuid, party_role text)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_type = 'order' then
    return query select o.buyer_id, 'buyer'::text from orders o where o.id = p_id
      union all select o.seller_id, 'seller' from orders o where o.id = p_id
      union all select o.agent_id, 'transporter' from orders o where o.id = p_id and o.agent_id is not null;
  elsif p_type = 'sourcing_request' then
    return query select r.client_id, 'client'::text from sourcing_requests r where r.id = p_id
      union all select r.sourcer_id, 'sourcer' from sourcing_requests r where r.id = p_id and r.sourcer_id is not null;
  else
    raise exception 'Unknown transaction type %.', p_type;
  end if;
end $$;
revoke all on function transaction_party_list(text, uuid) from public, anon, authenticated;

create or replace function is_transaction_party(p_type text, p_id uuid, p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from transaction_party_list(p_type, p_id) t where t.user_id = p_user)
$$;
revoke all on function is_transaction_party(text, uuid, uuid) from public, anon, authenticated;

-- ---- Adjudication terms (what people agree to before a jury can bind them) -------------------------------------
create table if not exists adjudication_terms (
  version int primary key,
  title text not null,
  body text not null,
  scope text not null,
  published_at timestamptz not null default now(),
  is_current boolean not null default false
);
create unique index if not exists adjudication_terms_one_current on adjudication_terms(is_current) where is_current;
alter table adjudication_terms enable row level security;
create policy adjudication_terms_read on adjudication_terms for select using (true);
create trigger adjudication_terms_append_only before update or delete on adjudication_terms for each row execute function block_ledger_mutation();

create table if not exists adjudication_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  version int not null references adjudication_terms(version),
  context text not null default 'account',
  accepted_at timestamptz not null default now(),
  unique (user_id, version)
);
alter table adjudication_acceptances enable row level security;
create policy adjudication_acceptances_own on adjudication_acceptances for select using (user_id = auth.uid());
create trigger adjudication_acceptances_append_only before update or delete on adjudication_acceptances for each row execute function block_ledger_mutation();

create or replace function accept_adjudication_terms(p_version int, p_context text default 'account') returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from adjudication_terms where version = p_version and is_current) then raise exception 'That version of the terms is not the current one.'; end if;
  insert into adjudication_acceptances (user_id, version, context) values (auth.uid(), p_version, coalesce(p_context, 'account')) on conflict do nothing;
end $$;
grant execute on function accept_adjudication_terms(int, text) to authenticated;

create or replace function has_accepted_current_adjudication_terms(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from adjudication_acceptances a join adjudication_terms t on t.version = a.version and t.is_current where a.user_id = p_user)
$$;
revoke all on function has_accepted_current_adjudication_terms(uuid) from public, anon, authenticated;

-- The wording below is a working draft that describes the mechanism. It has NOT been reviewed by a lawyer and must be replaced
-- (and the version bumped) before the jury can be described to users as binding.
insert into adjudication_terms (version, title, body, scope, is_current) values (1, 'Dispute resolution and community adjudication (draft)',
 'If a transaction dispute cannot be settled with a TES mediator, a panel of eligible community members may be asked to decide it. Before a case goes to a panel you will see the evidence bundle, the rules, and the options on the ballot. A panel decision applies to the contractual outcome of that transaction inside TES (for example how held funds are shared). It does not override the law, a court order or a payment provider''s rules, and it does not remove rights that cannot legally be waived.',
 'Applies to funds and obligations held or coordinated by TES for the transaction in dispute.', true)
on conflict do nothing;
