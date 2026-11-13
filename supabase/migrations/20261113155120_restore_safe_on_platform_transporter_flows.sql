-- Safe, on-platform transporter address book and read helpers.
-- This intentionally does NOT create managed off-platform accounts, bank-entry flows,
-- automatic payouts, or any new money movement.
create table if not exists public.known_transporters (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.profiles(id) on delete cascade,
  nickname text check (nickname is null or length(nickname) <= 60),
  created_at timestamptz not null default now(),
  primary key (owner_id, agent_id),
  check (owner_id <> agent_id)
);
alter table public.known_transporters enable row level security;
drop policy if exists known_transporters_select_own on public.known_transporters;
create policy known_transporters_select_own on public.known_transporters
  for select to authenticated using (owner_id = (select auth.uid()));
revoke all on public.known_transporters from anon;
revoke insert, update, delete on public.known_transporters from authenticated;
grant select on public.known_transporters to authenticated;

alter table public.sourcing_requests
  add column if not exists transporter_id uuid references public.profiles(id);

create or replace function public.my_transporters()
returns table (
  agent_id uuid, name text, phone text, nickname text, managed boolean, claimed boolean, on_app boolean, auto_payout boolean,
  bank_name text, account_last4 text, has_payout boolean, created_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated.'; end if;
  return query
    select k.agent_id, p.display_name,
      case when p.username like '+%' then p.username else null end,
      k.nickname, false, true, true, false, null::text, null::text, false, k.created_at
    from public.known_transporters k
    join public.profiles p on p.id = k.agent_id
    join public.agent_profiles ap on ap.user_id = k.agent_id
    where k.owner_id = auth.uid()
    order by k.created_at desc;
end $$;

create or replace function public.find_transporter(p_phone text)
returns table (agent_id uuid, name text, on_app boolean, already_known boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_phone text := public._norm_phone(p_phone);
  v_wait int;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if v_phone is null then raise exception 'Enter a valid phone number, for example 0803 123 4567.'; end if;
  v_wait := public.rate_limit_hit(v_uid, 'find_transporter', 20, 3600);
  if v_wait > 0 then raise exception 'Too many lookups this hour. Please wait a little.'; end if;
  return query
    select ap.user_id, split_part(p.display_name, ' ', 1), true,
      exists (select 1 from public.known_transporters k where k.owner_id = v_uid and k.agent_id = ap.user_id)
    from public.agent_profiles ap
    join public.profiles p on p.id = ap.user_id
    where ap.user_id <> v_uid and p.username = v_phone
    limit 1;
end $$;

create or replace function public.add_known_transporter(p_agent uuid, p_nickname text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if p_agent is null or p_agent = v_uid then raise exception 'Choose another TES transporter.'; end if;
  if not exists (select 1 from public.agent_profiles where user_id = p_agent) then
    raise exception 'That person is not a transporter on TES.';
  end if;
  insert into public.known_transporters(owner_id, agent_id, nickname)
  values (v_uid, p_agent, nullif(left(trim(coalesce(p_nickname, '')), 60), ''))
  on conflict (owner_id, agent_id) do update set nickname = excluded.nickname;
end $$;

create or replace function public.remove_known_transporter(p_agent uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated.'; end if;
  delete from public.known_transporters where owner_id = auth.uid() and agent_id = p_agent;
end $$;

create or replace function public.set_sourcing_transporter(p_request uuid, p_agent uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_request public.sourcing_requests%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select * into v_request from public.sourcing_requests where id = p_request;
  if not found or v_uid not in (v_request.client_id, v_request.sourcer_id) then
    raise exception 'Request not found.';
  end if;
  if p_agent is not null and not exists (
    select 1 from public.known_transporters k
    join public.agent_profiles ap on ap.user_id = k.agent_id
    where k.owner_id = v_uid and k.agent_id = p_agent
  ) then raise exception 'Choose a transporter from your saved list first.'; end if;
  update public.sourcing_requests set transporter_id = p_agent where id = p_request;
end $$;

create or replace function public.sourcing_transporter(p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_request public.sourcing_requests%rowtype; v_name text;
begin
  if auth.uid() is null then raise exception 'Not authenticated.'; end if;
  select * into v_request from public.sourcing_requests where id = p_request;
  if not found or auth.uid() not in (v_request.client_id, v_request.sourcer_id) then
    raise exception 'Request not found.';
  end if;
  if v_request.transporter_id is null then return jsonb_build_object('chosen', false); end if;
  select display_name into v_name from public.profiles where id = v_request.transporter_id;
  return jsonb_build_object('chosen', true, 'agentId', v_request.transporter_id, 'name', v_name, 'onApp', true);
end $$;

create or replace function public.order_transporter_payout(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_order public.orders%rowtype; v_agent uuid; v_name text;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select * into v_order from public.orders where id = p_order;
  if not found or v_uid not in (v_order.buyer_id, v_order.seller_id) then raise exception 'Order not found.'; end if;
  v_agent := coalesce(v_order.agent_id, v_order.selected_delivery_agent_id);
  if v_agent is null then return jsonb_build_object('hasTransporter', false); end if;
  select display_name into v_name from public.profiles where id = v_agent;
  return jsonb_build_object(
    'hasTransporter', true, 'agentId', v_agent, 'name', v_name,
    'managed', false, 'claimed', true, 'canEnterPayout', false,
    'hasPayout', false, 'bankName', null, 'accountLast4', null,
    'autoPayout', false, 'orderStatus', v_order.status::text,
    'payoutStatus', null, 'payoutNote', null
  );
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'my_transporters()', 'find_transporter(text)', 'add_known_transporter(uuid,text)',
    'remove_known_transporter(uuid)', 'set_sourcing_transporter(uuid,uuid)',
    'sourcing_transporter(uuid)', 'order_transporter_payout(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;
