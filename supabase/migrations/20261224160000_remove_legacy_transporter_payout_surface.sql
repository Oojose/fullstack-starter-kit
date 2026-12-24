begin;

-- The address book remains useful for assigning an optional, known transporter.
-- It must not expose another person's bank details or legacy automatic-payout settings.
drop function if exists public.my_transporters();

create function public.my_transporters()
returns table (
  agent_id uuid,
  name text,
  phone text,
  nickname text,
  managed boolean,
  claimed boolean,
  on_app boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.' using errcode = '42501';
  end if;

  return query
    select
      k.agent_id,
      p.display_name,
      coalesce(ap.phone, p.phone),
      k.nickname,
      ap.managed,
      (ap.claimed_at is not null),
      (not ap.managed or ap.claimed_at is not null),
      k.created_at
    from public.known_transporters k
    join public.profiles p on p.id = k.agent_id
    join public.agent_profiles ap on ap.user_id = k.agent_id
    where k.owner_id = auth.uid()
    order by k.created_at desc;
end;
$$;

revoke all on function public.my_transporters() from public, anon;
grant execute on function public.my_transporters() to authenticated;

-- This legacy payout-named RPC is replaced by a status-only, non-financial query.
drop function if exists public.order_transporter_payout(uuid);

create function public.order_transporter_status(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_agent uuid;
  v_name text;
  v_managed boolean := false;
  v_claimed_at timestamptz;
  v_claimed boolean := false;
begin
  if v_uid is null then raise exception 'Not authenticated.' using errcode = '42501'; end if;
  select * into v_order from public.orders where id = p_order;
  if not found or (v_uid is distinct from v_order.buyer_id and v_uid is distinct from v_order.seller_id) then
    raise exception 'Order not found.' using errcode = '42501';
  end if;
  v_agent := coalesce(v_order.agent_id, v_order.selected_delivery_agent_id);
  if v_agent is null then return jsonb_build_object('hasTransporter', false); end if;
  select display_name into v_name from public.profiles where id = v_agent;
  select managed, claimed_at into v_managed, v_claimed_at from public.agent_profiles where user_id = v_agent;
  if found then
    v_managed := coalesce(v_managed, false);
    v_claimed := not v_managed or v_claimed_at is not null;
  else
    v_managed := false;
    v_claimed := false;
  end if;
  return jsonb_build_object(
    'hasTransporter', true, 'agentId', v_agent, 'name', v_name,
    'managed', v_managed, 'claimed', v_claimed
  );
end;
$$;

revoke all on function public.order_transporter_status(uuid) from public, anon;
grant execute on function public.order_transporter_status(uuid) to authenticated;

-- Remove the automatic bank-payout switch. The EscrowPay delivery-fee payment
-- remains separate from seller releases; no transporter bank transfer is triggered.
alter table public.agent_profiles drop column if exists auto_payout;

commit;
