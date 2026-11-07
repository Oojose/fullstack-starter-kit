-- 0042: privacy requests. A person can ask for a copy of their data or for their account to be deleted. Deleting an account that has money or
-- transaction history is never automatic (financial records have to be kept), so each request is reviewed and answered by TES operations,
-- with the decision audited and the person notified.
create table if not exists account_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('data_export', 'account_deletion')),
  status text not null default 'open' check (status in ('open', 'in_review', 'completed', 'declined')),
  reason text check (reason is null or char_length(reason) <= 1000),
  resolution_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references profiles(id)
);
create unique index if not exists account_requests_one_open on account_requests(user_id, kind) where status in ('open', 'in_review');
create index if not exists account_requests_status_idx on account_requests(status, created_at);
alter table account_requests enable row level security;
create policy account_requests_own_read on account_requests for select using (user_id = auth.uid());
create policy account_requests_own_insert on account_requests for insert with check (user_id = auth.uid() and status = 'open' and resolution_note is null and resolved_at is null and resolved_by is null);
-- No update/delete policy: only the admin function below changes a request.

create or replace function admin_list_account_requests(p_status text default null, p_limit int default 100, p_offset int default 0)
returns table (id uuid, user_id uuid, user_name text, user_email text, role user_role, kind text, status text, reason text, resolution_note text, created_at timestamptz, resolved_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select r.id, r.user_id, p.display_name, p.email, p.role, r.kind, r.status, r.reason, r.resolution_note, r.created_at, r.resolved_at
    from account_requests r join profiles p on p.id = r.user_id
    where (p_status is null or r.status = p_status)
    order by (r.status in ('open', 'in_review')) desc, r.created_at asc
    limit greatest(1, least(coalesce(p_limit, 100), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

create or replace function admin_resolve_account_request(p_id uuid, p_status text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_req account_requests;
begin
  perform assert_platform_admin();
  if p_status not in ('in_review', 'completed', 'declined') then raise exception 'Status must be in_review, completed or declined.'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'A note for the person is required.'; end if;
  select * into v_req from account_requests where id = p_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if v_req.status in ('completed', 'declined') then raise exception 'This request has already been closed.'; end if;
  if v_req.user_id = auth.uid() then raise exception 'You can''t decide your own request.'; end if;
  update account_requests set status = p_status, resolution_note = trim(p_note),
    resolved_at = case when p_status = 'in_review' then null else now() end, resolved_by = auth.uid() where id = p_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, before_state, after_state)
    values (auth.uid(), 'ACCOUNT_REQUEST_' || upper(p_status), 'account_request', p_id, jsonb_build_object('status', v_req.status),
            jsonb_build_object('status', p_status, 'kind', v_req.kind, 'summary', case v_req.kind when 'data_export' then 'Data export request' else 'Account deletion request' end || ' → ' || p_status || ' — ' || trim(p_note)));
  insert into notifications(user_id, event_type, title, body)
    values (v_req.user_id, 'order_status_change', case v_req.kind when 'data_export' then 'Your data export request' else 'Your account deletion request' end, 'Status: ' || replace(p_status, '_', ' ') || '. ' || trim(p_note));
end $$;
revoke all on function admin_list_account_requests(text, int, int) from public, anon;
revoke all on function admin_resolve_account_request(uuid, text, text) from public, anon;
grant execute on function admin_list_account_requests(text, int, int) to authenticated;
grant execute on function admin_resolve_account_request(uuid, text, text) to authenticated;
