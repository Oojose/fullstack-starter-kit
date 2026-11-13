-- Consolidate overlapping read policies without widening row access.
-- Replace role predicates with TO clauses and use stable auth values as initplans.

-- 1) Platform configuration: public-to-authenticated reads; admin-only writes.
drop policy if exists dispatch_weights_admin_write on public.dispatch_weight_configs;
drop policy if exists dispatch_weights_select_all on public.dispatch_weight_configs;
create policy dispatch_weights_select_all on public.dispatch_weight_configs
  for select to authenticated using (true);
create policy dispatch_weights_admin_insert on public.dispatch_weight_configs
  for insert to authenticated with check (public.caller_is_platform_admin());
create policy dispatch_weights_admin_update on public.dispatch_weight_configs
  for update to authenticated using (public.caller_is_platform_admin())
  with check (public.caller_is_platform_admin());
create policy dispatch_weights_admin_delete on public.dispatch_weight_configs
  for delete to authenticated using (public.caller_is_platform_admin());

drop policy if exists fee_rules_admin_write on public.fee_rules;
drop policy if exists fee_rules_select_all on public.fee_rules;
create policy fee_rules_select_all on public.fee_rules
  for select to authenticated using (true);
create policy fee_rules_admin_insert on public.fee_rules
  for insert to authenticated with check (public.caller_is_platform_admin());
create policy fee_rules_admin_update on public.fee_rules
  for update to authenticated using (public.caller_is_platform_admin())
  with check (public.caller_is_platform_admin());
create policy fee_rules_admin_delete on public.fee_rules
  for delete to authenticated using (public.caller_is_platform_admin());

drop policy if exists commission_configs_admin_write on public.platform_commission_configs;
drop policy if exists commission_configs_select_all on public.platform_commission_configs;
create policy commission_configs_select_all on public.platform_commission_configs
  for select to authenticated using (true);
create policy commission_configs_admin_insert on public.platform_commission_configs
  for insert to authenticated with check (public.caller_is_platform_admin());
create policy commission_configs_admin_update on public.platform_commission_configs
  for update to authenticated using (public.caller_is_platform_admin())
  with check (public.caller_is_platform_admin());
create policy commission_configs_admin_delete on public.platform_commission_configs
  for delete to authenticated using (public.caller_is_platform_admin());

-- Sourcer service areas are readable by signed-in users; only the owner can write.
drop policy if exists sourcer_areas_owner on public.sourcer_service_areas;
drop policy if exists sourcer_areas_read on public.sourcer_service_areas;
create policy sourcer_areas_read on public.sourcer_service_areas
  for select to authenticated using (true);
create policy sourcer_areas_owner_insert on public.sourcer_service_areas
  for insert to authenticated with check (sourcer_id = (select auth.uid()));
create policy sourcer_areas_owner_update on public.sourcer_service_areas
  for update to authenticated using (sourcer_id = (select auth.uid()))
  with check (sourcer_id = (select auth.uid()));
create policy sourcer_areas_owner_delete on public.sourcer_service_areas
  for delete to authenticated using (sourcer_id = (select auth.uid()));

-- 2) Profiles: preserve self-read and counterparty-read as one OR policy.
drop policy if exists profiles_select_counterparty on public.profiles;
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_visible on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.orders o
      where ((o.buyer_id = profiles.id) or (o.seller_id = profiles.id))
        and ((o.buyer_id = (select auth.uid()))
          or (o.seller_id = (select auth.uid()))
          or (o.agent_id = (select auth.uid())))
    )
    or exists (
      select 1 from public.deals d
      where ((d.buyer_id = profiles.id) or (d.seller_id = profiles.id) or (d.agent_id = profiles.id))
        and ((d.buyer_id = (select auth.uid()))
          or (d.seller_id = (select auth.uid()))
          or (d.agent_id = (select auth.uid())))
    )
  );

-- 3) Staff directory: the staff member sees their own assignment; admins see all.
drop policy if exists staff_members_read_admin on public.staff_members;
drop policy if exists staff_members_read_own on public.staff_members;
create policy staff_members_read_access on public.staff_members
  for select to authenticated
  using (public.caller_is_platform_admin() or user_id = (select auth.uid()));

-- 4) Dispute read paths: combine party and staff access with the same OR semantics.
drop policy if exists dispute_restrictions_party on public.dispute_chat_restrictions;
drop policy if exists dispute_restrictions_staff on public.dispute_chat_restrictions;
create policy dispute_chat_restrictions_select_access on public.dispute_chat_restrictions
  for select to authenticated
  using (public._dispute_party(dispute_id) or public._dispute_staff(dispute_id));

drop policy if exists dispute_events_party on public.dispute_events;
drop policy if exists dispute_events_staff on public.dispute_events;
create policy dispute_events_select_access on public.dispute_events
  for select to authenticated
  using (
    (public._dispute_party(dispute_id) and kind not like 'internal%')
    or public._dispute_staff(dispute_id)
  );

drop policy if exists dispute_evidence_party on public.dispute_evidence;
drop policy if exists dispute_evidence_staff on public.dispute_evidence;
create policy dispute_evidence_select_access on public.dispute_evidence
  for select to authenticated
  using (
    (public._dispute_party(dispute_id) and kind <> 'mediator_note')
    or public.staff_has_role('dispute_mediator')
  );

drop policy if exists dispute_tasks_party on public.dispute_execution_tasks;
drop policy if exists dispute_tasks_staff on public.dispute_execution_tasks;
create policy dispute_execution_tasks_select_access on public.dispute_execution_tasks
  for select to authenticated
  using (
    public._dispute_party(dispute_id)
    or public.staff_has_role('dispute_mediator')
    or public.staff_has_role('finance_operator')
  );

drop policy if exists dispute_info_requests_party on public.dispute_info_requests;
drop policy if exists dispute_info_requests_staff on public.dispute_info_requests;
create policy dispute_info_requests_select_access on public.dispute_info_requests
  for select to authenticated
  using (public._dispute_party(dispute_id) or public.staff_has_role('dispute_mediator'));

drop policy if exists dispute_messages_party on public.dispute_messages;
drop policy if exists dispute_messages_staff on public.dispute_messages;
create policy dispute_messages_select_access on public.dispute_messages
  for select to authenticated
  using (public._dispute_party(dispute_id) or public.staff_has_role('dispute_mediator'));

drop policy if exists dispute_participants_party on public.dispute_participants;
drop policy if exists dispute_participants_staff on public.dispute_participants;
create policy dispute_participants_select_access on public.dispute_participants
  for select to authenticated
  using (public._dispute_party(dispute_id) or public._dispute_staff(dispute_id));

drop policy if exists dispute_responses_party on public.dispute_proposal_responses;
drop policy if exists dispute_responses_staff on public.dispute_proposal_responses;
create policy dispute_proposal_responses_select_access on public.dispute_proposal_responses
  for select to authenticated
  using (
    exists (
      select 1 from public.dispute_proposals p
      where p.id = dispute_proposal_responses.proposal_id
        and public._dispute_party(p.dispute_id)
    )
    or public.staff_has_role('dispute_mediator')
    or public.staff_has_role('finance_operator')
  );

drop policy if exists dispute_proposals_party on public.dispute_proposals;
drop policy if exists dispute_proposals_staff on public.dispute_proposals;
create policy dispute_proposals_select_access on public.dispute_proposals
  for select to authenticated
  using (
    (public._dispute_party(dispute_id) and status <> 'draft')
    or public.staff_has_role('dispute_mediator')
  );

drop policy if exists disputes_party on public.disputes;
drop policy if exists disputes_staff on public.disputes;
create policy disputes_select_access on public.disputes
  for select to authenticated
  using (public._dispute_party(id) or public._dispute_staff(id));

-- 5) Support read paths: retain customer visibility limits and staff access.
drop policy if exists support_events_owner on public.support_ticket_events;
drop policy if exists support_events_staff on public.support_ticket_events;
create policy support_ticket_events_select_access on public.support_ticket_events
  for select to authenticated
  using (
    (
      exists (
        select 1 from public.support_tickets t
        where t.id = support_ticket_events.ticket_id
          and t.user_id = (select auth.uid())
      )
      and kind = any (array['opened','status','reopened','resolved','assigned']::text[])
    )
    or public._is_support_staff()
  );

drop policy if exists support_messages_owner on public.support_ticket_messages;
drop policy if exists support_messages_staff on public.support_ticket_messages;
create policy support_ticket_messages_select_access on public.support_ticket_messages
  for select to authenticated
  using (
    (
      visibility = 'public'
      and exists (
        select 1 from public.support_tickets t
        where t.id = support_ticket_messages.ticket_id
          and t.user_id = (select auth.uid())
      )
    )
    or public._is_support_staff()
  );

drop policy if exists support_tickets_owner on public.support_tickets;
drop policy if exists support_tickets_staff on public.support_tickets;
create policy support_tickets_select_access on public.support_tickets
  for select to authenticated
  using (user_id = (select auth.uid()) or public._is_support_staff());

-- An explicit FALSE policy is unnecessary: with RLS enabled and no anon policy, anon has no access.
drop policy if exists user_roles_anonymous_none on public.user_roles;
drop policy if exists user_roles_read_own on public.user_roles;
create policy user_roles_read_own on public.user_roles
  for select to authenticated using (user_id = (select auth.uid()));

-- 6) Enforce the same staff-role allowlist at the database boundary, not only in the UI.
create or replace function public.admin_set_staff_roles(
  p_user uuid,
  p_roles text[],
  p_active boolean,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_before jsonb;
  v_roles text[] := coalesce(p_roles, '{}'::text[]);
begin
  perform public.assert_platform_admin();

  if p_user is null then
    raise exception 'Choose a staff account.' using errcode = '22023';
  end if;
  if p_user = auth.uid() then
    raise exception 'You can''t change your own staff roles.' using errcode = 'insufficient_privilege';
  end if;
  if length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'A meaningful audit note of at least 5 characters is required.' using errcode = '22023';
  end if;
  if p_active is null then
    raise exception 'Choose whether this staff assignment is active.' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_roles) as x(role)
    where x.role is null
       or x.role not in (
         'support_agent','support_lead','dispute_mediator','finance_operator',
         'verification_reviewer','jury_coordinator','logistics_operator'
       )
  ) then
    raise exception 'One or more staff roles are not supported.' using errcode = '22023';
  end if;
  if cardinality(v_roles) <> (
    select count(distinct x.role)::integer from unnest(v_roles) as x(role)
  ) then
    raise exception 'Duplicate staff roles are not allowed.' using errcode = '22023';
  end if;
  if p_active and cardinality(v_roles) = 0 then
    raise exception 'An active staff assignment must include at least one role.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'Person not found.' using errcode = '22023';
  end if;

  select to_jsonb(s) into v_before
  from public.staff_members s
  where user_id = p_user;

  insert into public.staff_members (user_id, roles, active, granted_by, note)
  values (p_user, v_roles, p_active, auth.uid(), p_note)
  on conflict (user_id) do update
    set roles = excluded.roles,
        active = excluded.active,
        granted_by = auth.uid(),
        granted_at = now(),
        note = excluded.note;

  insert into public.audit_log (
    actor_user_id, action, entity_type, entity_id, before_state, after_state, metadata
  )
  values (
    auth.uid(), 'STAFF_ROLES_SET', 'staff_member', p_user, v_before,
    jsonb_build_object('roles', v_roles, 'active', p_active),
    jsonb_build_object('note', p_note)
  );
end
$function$;

-- 7) The two unique indexes are identical; keep the more descriptive canonical index.
drop index if exists public.one_purchase_per_request;

-- 8) Supabase's init-plan recommendation: evaluate stable JWT helpers once per statement.
do $$
declare
  p record;
  v_qual text;
  v_check text;
  v_stmt text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
  loop
    v_qual := p.qual;
    v_check := p.with_check;

    if v_qual is not null then
      v_qual := regexp_replace(v_qual, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'gi');
      v_qual := regexp_replace(v_qual, '(?<!SELECT )auth\.jwt\(\)', '(SELECT auth.jwt())', 'gi');
    end if;
    if v_check is not null then
      v_check := regexp_replace(v_check, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'gi');
      v_check := regexp_replace(v_check, '(?<!SELECT )auth\.jwt\(\)', '(SELECT auth.jwt())', 'gi');
    end if;

    if v_qual is distinct from p.qual or v_check is distinct from p.with_check then
      v_stmt := format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
      if v_qual is not null then
        v_stmt := v_stmt || format(' USING (%s)', v_qual);
      end if;
      if v_check is not null then
        v_stmt := v_stmt || format(' WITH CHECK (%s)', v_check);
      end if;
      execute v_stmt;
    end if;
  end loop;
end
$$;
