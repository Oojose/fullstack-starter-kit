-- 0045: support center. Anyone signed in can contact support about anything; staff see tickets, not unrelated private data.
-- All writes go through the functions below (they check who is calling, keep internal notes apart from replies, and log every change).

create sequence if not exists support_ticket_seq;

create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('TES-S-' || lpad(nextval('support_ticket_seq')::text, 6, '0')),
  user_id uuid not null references profiles(id) on delete cascade,
  category text not null check (category in ('account_access','registration_verification','deposit_payment','withdrawal_payout','sourcing_request','seller_issue','transporter_issue','delivery_incident','fraud_suspicious','technical','privacy','general','transaction_dispute')),
  subcategory text check (subcategory is null or char_length(subcategory) <= 80),
  subject text not null check (char_length(trim(subject)) between 3 and 140),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','assigned','awaiting_user','under_investigation','escalated','resolved','closed')),
  assigned_to uuid references profiles(id),
  related_type text check (related_type in ('order','sourcing_request','shipment','dispute','withdrawal','deposit')),
  related_id uuid,
  first_response_at timestamptz,
  sla_due_at timestamptz not null,
  escalated_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  reopened_count int not null default 0,
  resolution_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user_idx on support_tickets(user_id, created_at desc);
create index if not exists support_tickets_queue_idx on support_tickets(status, priority, sla_due_at);
create index if not exists support_tickets_assignee_idx on support_tickets(assigned_to, status);

create table if not exists support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  author_id uuid references profiles(id),
  author_kind text not null check (author_kind in ('user','staff','system')),
  visibility text not null default 'public' check (visibility in ('public','internal')),
  body text not null check (char_length(trim(body)) between 1 and 4000),
  attachments jsonb not null default '[]',
  created_at timestamptz not null default now(),
  check (author_kind <> 'user' or visibility = 'public')
);
create index if not exists support_ticket_messages_idx on support_ticket_messages(ticket_id, created_at);

create table if not exists support_ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  actor_id uuid references profiles(id),
  kind text not null,
  from_status text, to_status text,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists support_ticket_events_idx on support_ticket_events(ticket_id, created_at);

create trigger support_ticket_messages_append_only before update or delete on support_ticket_messages for each row execute function block_ledger_mutation();
create trigger support_ticket_events_append_only before update or delete on support_ticket_events for each row execute function block_ledger_mutation();

alter table support_tickets enable row level security;
alter table support_ticket_messages enable row level security;
alter table support_ticket_events enable row level security;

create or replace function _is_support_staff() returns boolean language sql stable security definer set search_path = public as $$
  select staff_has_any_role(array['support_agent','support_lead'])
$$;
revoke all on function _is_support_staff() from public, anon;
grant execute on function _is_support_staff() to authenticated;

create policy support_tickets_owner on support_tickets for select using (user_id = auth.uid());
create policy support_tickets_staff on support_tickets for select using (_is_support_staff());
-- A person sees their own conversation, minus internal notes. Staff see everything on the tickets they can see.
create policy support_messages_owner on support_ticket_messages for select using (visibility = 'public' and exists (select 1 from support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));
create policy support_messages_staff on support_ticket_messages for select using (_is_support_staff());
create policy support_events_owner on support_ticket_events for select using (exists (select 1 from support_tickets t where t.id = ticket_id and t.user_id = auth.uid()) and kind in ('opened','status','reopened','resolved','assigned'));
create policy support_events_staff on support_ticket_events for select using (_is_support_staff());

-- ---- Rules --------------------------------------------------------------------------------------------------------
create or replace function support_priority_for(p_category text) returns text language sql immutable as $$
  select case p_category when 'fraud_suspicious' then 'high' when 'delivery_incident' then 'high' when 'withdrawal_payout' then 'high' when 'account_access' then 'high' when 'general' then 'low' else 'normal' end
$$;
create or replace function support_sla_hours(p_priority text) returns int language sql immutable as $$
  select case p_priority when 'urgent' then 2 when 'high' then 8 when 'normal' then 24 else 72 end
$$;
-- Allowed status moves. Users may only move their own ticket from resolved back to open (and only for 7 days); closed is final.
create or replace function support_transition_allowed(p_from text, p_to text) returns boolean language sql immutable as $$
  select (p_from, p_to) in (
    ('open','assigned'),('open','under_investigation'),('open','awaiting_user'),('open','escalated'),('open','resolved'),
    ('assigned','under_investigation'),('assigned','awaiting_user'),('assigned','escalated'),('assigned','resolved'),('assigned','open'),
    ('under_investigation','awaiting_user'),('under_investigation','escalated'),('under_investigation','resolved'),('under_investigation','assigned'),
    ('awaiting_user','open'),('awaiting_user','under_investigation'),('awaiting_user','resolved'),('awaiting_user','escalated'),
    ('escalated','under_investigation'),('escalated','assigned'),('escalated','resolved'),
    ('resolved','open'),('resolved','closed'))
$$;

-- ---- Commands -----------------------------------------------------------------------------------------------------
create or replace function support_open_ticket(p_category text, p_subcategory text, p_subject text, p_body text, p_related_type text default null, p_related_id uuid default null, p_attachments jsonb default '[]')
returns support_tickets language plpgsql security definer set search_path = public as $$
declare v_t support_tickets; v_prio text; v_open int;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Describe the problem so we can help.'; end if;
  select count(*) into v_open from support_tickets where user_id = auth.uid() and status not in ('resolved','closed');
  if v_open >= 10 then raise exception 'You already have 10 open cases. Please wait for a reply or add to an existing case.' using errcode = 'check_violation'; end if;
  if p_related_id is not null and p_related_type in ('order','sourcing_request') and not is_transaction_party(p_related_type, p_related_id, auth.uid()) then
    raise exception 'You can only link a case to a transaction you take part in.' using errcode = 'insufficient_privilege';
  end if;
  v_prio := support_priority_for(p_category);
  insert into support_tickets (user_id, category, subcategory, subject, priority, related_type, related_id, sla_due_at)
  values (auth.uid(), p_category, p_subcategory, p_subject, v_prio, p_related_type, p_related_id, now() + make_interval(hours => support_sla_hours(v_prio)))
  returning * into v_t;
  insert into support_ticket_messages (ticket_id, author_id, author_kind, body, attachments) values (v_t.id, auth.uid(), 'user', p_body, coalesce(p_attachments, '[]'));
  insert into support_ticket_events (ticket_id, actor_id, kind, to_status) values (v_t.id, auth.uid(), 'opened', 'open');
  return v_t;
end $$;
grant execute on function support_open_ticket(text, text, text, text, text, uuid, jsonb) to authenticated;

create or replace function support_post_message(p_ticket uuid, p_body text, p_internal boolean default false, p_attachments jsonb default '[]')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_t support_tickets; v_staff boolean := _is_support_staff(); v_id uuid;
begin
  select * into v_t from support_tickets where id = p_ticket for update;
  if not found or (v_t.user_id <> auth.uid() and not v_staff) then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if v_t.status = 'closed' then raise exception 'This case is closed. Open a new case and mention % if you still need help.', v_t.ref using errcode = 'check_violation'; end if;
  if p_internal and not v_staff then raise exception 'Only staff can write internal notes.' using errcode = 'insufficient_privilege'; end if;
  insert into support_ticket_messages (ticket_id, author_id, author_kind, visibility, body, attachments)
  values (p_ticket, auth.uid(), case when v_t.user_id = auth.uid() then 'user' else 'staff' end, case when p_internal then 'internal' else 'public' end, p_body, coalesce(p_attachments, '[]'))
  returning id into v_id;
  if v_t.user_id = auth.uid() then
    if v_t.status = 'awaiting_user' then
      update support_tickets set status = case when assigned_to is null then 'open' else 'assigned' end, updated_at = now() where id = p_ticket;
      insert into support_ticket_events (ticket_id, actor_id, kind, from_status, to_status) values (p_ticket, auth.uid(), 'status', 'awaiting_user', case when v_t.assigned_to is null then 'open' else 'assigned' end);
    elsif v_t.status = 'resolved' then
      raise exception 'This case is resolved. Reopen it if the problem is not fixed.' using errcode = 'check_violation';
    else update support_tickets set updated_at = now() where id = p_ticket; end if;
  elsif not p_internal then
    update support_tickets set first_response_at = coalesce(first_response_at, now()), updated_at = now() where id = p_ticket;
    perform _notify(v_t.user_id, 'support_reply', 'New reply on ' || v_t.ref, 'Support replied to your case: ' || v_t.subject);
  end if;
  return v_id;
end $$;
grant execute on function support_post_message(uuid, text, boolean, jsonb) to authenticated;

create or replace function support_assign(p_ticket uuid, p_assignee uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_t support_tickets;
begin
  perform assert_staff(array['support_agent','support_lead']);
  select * into v_t from support_tickets where id = p_ticket for update;
  if not found then raise exception 'Case not found.'; end if;
  -- Agents may take a case for themselves; handing one to someone else needs a lead.
  if p_assignee is distinct from auth.uid() and not staff_has_role('support_lead') then raise exception 'Only a support lead can assign a case to someone else.' using errcode = 'insufficient_privilege'; end if;
  if p_assignee is not null and not exists (select 1 from staff_members where user_id = p_assignee and active and roles && array['support_agent','support_lead']) then raise exception 'That person is not support staff.'; end if;
  update support_tickets set assigned_to = p_assignee, status = case when p_assignee is not null and status = 'open' then 'assigned' else status end, updated_at = now() where id = p_ticket;
  insert into support_ticket_events (ticket_id, actor_id, kind, from_status, to_status, detail) values (p_ticket, auth.uid(), 'assigned', v_t.status, case when p_assignee is not null and v_t.status = 'open' then 'assigned' else v_t.status end, jsonb_build_object('assignee', p_assignee));
end $$;
grant execute on function support_assign(uuid, uuid) to authenticated;

create or replace function support_set_status(p_ticket uuid, p_status text, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare v_t support_tickets; v_staff boolean := _is_support_staff();
begin
  select * into v_t from support_tickets where id = p_ticket for update;
  if not found or (v_t.user_id <> auth.uid() and not v_staff) then raise exception 'Case not found.' using errcode = 'insufficient_privilege'; end if;
  if p_status = 'closed' and not v_staff then raise exception 'Only support can close a case.' using errcode = 'insufficient_privilege'; end if;
  if not support_transition_allowed(v_t.status, p_status) then raise exception 'A % case can''t move to %.', v_t.status, p_status using errcode = 'check_violation'; end if;
  if not v_staff then
    -- The owner can only reopen a resolved case, within 7 days.
    if not (v_t.status = 'resolved' and p_status = 'open') then raise exception 'Only support can change this.' using errcode = 'insufficient_privilege'; end if;
    if v_t.resolved_at < now() - interval '7 days' then raise exception 'This case was resolved more than 7 days ago. Please open a new case.' using errcode = 'check_violation'; end if;
  end if;
  if p_status in ('escalated','resolved') and coalesce(trim(p_note), '') = '' then raise exception 'A note is required to %.', case p_status when 'resolved' then 'resolve a case' else 'escalate a case' end; end if;
  if p_status = 'closed' and not v_staff then raise exception 'Only support can close a case.' using errcode = 'insufficient_privilege'; end if;
  update support_tickets set status = p_status, updated_at = now(),
    resolved_at = case when p_status = 'resolved' then now() when p_status = 'open' then null else resolved_at end,
    closed_at = case when p_status = 'closed' then now() else closed_at end,
    escalated_at = case when p_status = 'escalated' then now() else escalated_at end,
    resolution_summary = case when p_status = 'resolved' then p_note else resolution_summary end,
    reopened_count = reopened_count + case when v_t.status = 'resolved' and p_status = 'open' then 1 else 0 end,
    sla_due_at = case when v_t.status = 'resolved' and p_status = 'open' then now() + make_interval(hours => support_sla_hours(priority)) else sla_due_at end
   where id = p_ticket;
  insert into support_ticket_events (ticket_id, actor_id, kind, from_status, to_status, detail)
  values (p_ticket, auth.uid(), case when v_t.status = 'resolved' and p_status = 'open' then 'reopened' when p_status = 'resolved' then 'resolved' else 'status' end, v_t.status, p_status, jsonb_build_object('note', p_note));
  if v_staff and v_t.user_id <> auth.uid() and p_status in ('awaiting_user','resolved','closed') then
    perform _notify(v_t.user_id, 'support_status', v_t.ref || ' is now ' || replace(p_status, '_', ' '), v_t.subject);
  end if;
end $$;
grant execute on function support_set_status(uuid, text, text) to authenticated;

create or replace function support_set_priority(p_ticket uuid, p_priority text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_old text;
begin
  perform assert_staff(array['support_agent','support_lead']);
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  select priority into v_old from support_tickets where id = p_ticket for update;
  if not found then raise exception 'Case not found.'; end if;
  update support_tickets set priority = p_priority, sla_due_at = created_at + make_interval(hours => support_sla_hours(p_priority)), updated_at = now() where id = p_ticket;
  insert into support_ticket_events (ticket_id, actor_id, kind, detail) values (p_ticket, auth.uid(), 'priority', jsonb_build_object('from', v_old, 'to', p_priority, 'note', p_note));
end $$;
grant execute on function support_set_priority(uuid, text, text) to authenticated;

-- ---- Queues and metrics for staff -----------------------------------------------------------------------------------
create or replace function support_list_queue(p_view text default 'unassigned', p_limit int default 50, p_offset int default 0)
returns table (id uuid, ref text, subject text, category text, priority text, status text, assigned_to uuid, assignee_name text, user_name text, sla_due_at timestamptz, overdue boolean, created_at timestamptz, updated_at timestamptz, reopened_count int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['support_agent','support_lead']);
  return query
    select t.id, t.ref, t.subject, t.category, t.priority, t.status, t.assigned_to, a.display_name, u.display_name, t.sla_due_at,
           (t.sla_due_at < now() and t.status not in ('resolved','closed')), t.created_at, t.updated_at, t.reopened_count
      from support_tickets t join profiles u on u.id = t.user_id left join profiles a on a.id = t.assigned_to
     where case p_view
        when 'unassigned' then t.assigned_to is null and t.status not in ('resolved','closed')
        when 'mine' then t.assigned_to = auth.uid() and t.status not in ('resolved','closed')
        when 'awaiting_user' then t.status = 'awaiting_user'
        when 'escalated' then t.status = 'escalated'
        when 'overdue' then t.sla_due_at < now() and t.status not in ('resolved','closed')
        when 'resolved' then t.status in ('resolved','closed')
        else true end
     order by case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.sla_due_at
     limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
grant execute on function support_list_queue(text, int, int) to authenticated;

create or replace function support_metrics(p_from timestamptz default now() - interval '30 days', p_to timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform assert_staff(array['support_agent','support_lead']);
  select jsonb_build_object(
    'opened', count(*) filter (where created_at between p_from and p_to),
    'backlog', count(*) filter (where status not in ('resolved','closed')),
    'overdue', count(*) filter (where status not in ('resolved','closed') and sla_due_at < now()),
    'median_first_response_minutes', (select round((percentile_cont(0.5) within group (order by extract(epoch from first_response_at - created_at) / 60))::numeric, 1) from support_tickets where first_response_at is not null and created_at between p_from and p_to),
    'median_resolution_hours', (select round((percentile_cont(0.5) within group (order by extract(epoch from resolved_at - created_at) / 3600))::numeric, 1) from support_tickets where resolved_at is not null and created_at between p_from and p_to),
    'reopened', count(*) filter (where reopened_count > 0 and created_at between p_from and p_to),
    'escalated', count(*) filter (where escalated_at is not null and created_at between p_from and p_to),
    'escalation_rate_pct', case when count(*) filter (where created_at between p_from and p_to) = 0 then 0 else round(100.0 * count(*) filter (where escalated_at is not null and created_at between p_from and p_to) / count(*) filter (where created_at between p_from and p_to), 1) end
  ) into r from support_tickets;
  return r;
end $$;
grant execute on function support_metrics(timestamptz, timestamptz) to authenticated;

do $$ declare t text; begin
  foreach t in array array['support_tickets','support_ticket_messages'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
