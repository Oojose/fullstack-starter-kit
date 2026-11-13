-- NULL-safe participant checks for all transporter helper RPCs.
create or replace function public.set_sourcing_transporter(p_request uuid, p_agent uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_request public.sourcing_requests%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select * into v_request from public.sourcing_requests where id = p_request;
  if not found or (v_uid is distinct from v_request.client_id and v_uid is distinct from v_request.sourcer_id) then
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
declare v_request public.sourcing_requests%rowtype; v_name text; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select * into v_request from public.sourcing_requests where id = p_request;
  if not found or (v_uid is distinct from v_request.client_id and v_uid is distinct from v_request.sourcer_id) then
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
  if not found or (v_uid is distinct from v_order.buyer_id and v_uid is distinct from v_order.seller_id) then
    raise exception 'Order not found.';
  end if;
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

revoke all on function public.set_sourcing_transporter(uuid,uuid), public.sourcing_transporter(uuid), public.order_transporter_payout(uuid) from public, anon;
grant execute on function public.set_sourcing_transporter(uuid,uuid), public.sourcing_transporter(uuid), public.order_transporter_payout(uuid) to authenticated, service_role;
