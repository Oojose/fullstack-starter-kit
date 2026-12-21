-- Pilot commission guardrails.
-- This prepares the system for a 0% pilot without bypassing the Admin + AAL2
-- publishing workflow. The active commission row is intentionally unchanged.

alter table public.orders
  alter column platform_commission_pct set default 0.00;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.platform_commission_configs'::regclass
      and conname = 'platform_commission_configs_commission_pct_check'
  ) then
    alter table public.platform_commission_configs
      add constraint platform_commission_configs_commission_pct_check
      check (commission_pct >= 0 and commission_pct <= 100) not valid;
  end if;
end
$$;

alter table public.platform_commission_configs
  validate constraint platform_commission_configs_commission_pct_check;

create or replace function public.my_service_charge()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_pct numeric;
begin
  if v_uid is null then
    raise exception 'AUTH: sign in first.';
  end if;

  select commission_pct into v_pct
  from public.platform_commission_configs
  where is_active
  limit 1;

  return jsonb_build_object(
    'commissionPct', coalesce(v_pct, 0),
    'firstDealFree', public._first_deal_waiver_available(v_uid)
  );
end
$function$;

create or replace function public.claim_broadcast(p_id uuid, p_unit_price numeric default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_b order_broadcasts%rowtype;
  v_price numeric;
  v_order uuid;
  v_comm numeric;
  v_total numeric;
  v_name text;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select p.role::text into v_role from profiles p where p.id = v_uid;
  if v_role not in ('seller', 'sourcer') then raise exception 'Switch to your seller or sourcer role to respond.'; end if;
  perform _sweep_broadcasts();
  if not exists (select 1 from broadcast_recipients where broadcast_id = p_id and user_id = v_uid and role = v_role) then
    raise exception 'This request wasn''t sent to you.';
  end if;
  select * into v_b from order_broadcasts where id = p_id;
  v_price := coalesce(p_unit_price, v_b.max_unit_price);
  if v_price <= 0 or v_price > v_b.max_unit_price then
    raise exception 'Your price must be above 0 and no more than the buyer''s limit (% %).', v_b.max_unit_price, v_b.currency;
  end if;

  -- Exactly one caller can win this UPDATE (row lock + the status check).
  update order_broadcasts
    set status = 'claimed', claimed_by = v_uid, claimed_role = v_role,
        claimed_unit_price = v_price, claimed_at = now()
    where id = p_id and status = 'open' and expires_at > now()
    returning * into v_b;
  if not found then raise exception 'TAKEN: someone else responded first, or the request has closed.'; end if;

  update broadcast_recipients
    set outcome = case when user_id = v_uid and role = v_role then 'claimed' else 'lost' end
    where broadcast_id = p_id and outcome = 'notified';

  if v_role = 'seller' then
    select commission_pct into v_comm from platform_commission_configs where is_active limit 1;
    -- Zero is the fail-safe pilot fallback; a published active config always wins.
    v_comm := coalesce(v_comm, 0);
    v_total := v_b.quantity * v_price;
    insert into orders (buyer_id, seller_id, status, currency, subtotal, total, item_summary, category,
                        platform_commission_pct, terms_accepted_at, accepted_at)
      values (v_b.buyer_id, v_uid, 'SUBMITTED', v_b.currency, v_total, v_total, v_b.item_summary,
              v_b.category, v_comm, now(), now())
      returning id into v_order;
    insert into order_items (order_id, description, quantity, unit_price, currency)
      values (v_order, v_b.item_summary, v_b.quantity, v_price, v_b.currency);
    insert into payments (order_id, payer_id, payee_id, rail, amount, currency, status)
      values (v_order, v_b.buyer_id, v_uid, v_b.rail::payment_rail, v_total, v_b.currency, 'pending');
    update order_broadcasts set order_id = v_order where id = p_id;
    insert into order_events (order_id, actor_user_id, event_type, from_status, to_status, metadata)
      values (v_order, v_uid, 'ORDER_FROM_BROADCAST', null, 'SUBMITTED', jsonb_build_object('broadcast', p_id));
    insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state)
      values (v_uid, 'BROADCAST_CLAIMED', 'order', v_order, jsonb_build_object('broadcast', p_id, 'unitPrice', v_price));
    select business_name into v_name from seller_profiles where user_id = v_uid;
    insert into notifications (user_id, event_type, title, body, related_order_id)
      values (v_b.buyer_id, 'broadcast_claimed', 'A seller accepted your request — pay to start',
              coalesce(v_name, 'A seller') || ' will supply ' || v_b.item_summary || ' at ' ||
              v_price::text || ' ' || v_b.currency || ' each. Pay now to lock the order in.', v_order);
  else
    select display_name into v_name from sourcer_profiles where user_id = v_uid;
    insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state)
      values (v_uid, 'BROADCAST_CLAIMED', 'broadcast', p_id, jsonb_build_object('role', 'sourcer'));
    insert into notifications (user_id, event_type, title, body)
      values (v_b.buyer_id, 'broadcast_claimed', 'A Sourcer will take your request',
              coalesce(v_name, 'A Sourcer') || ' can find ' || v_b.item_summary ||
              '. Confirm the Sourcer request to start (your budget is reserved from your wallet).');
  end if;

  return jsonb_build_object('ok', true, 'role', v_role, 'orderId', v_order, 'unitPrice', v_price);
end
$function$;

create or replace function public.admin_publish_commission(p_pct numeric, p_note text)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
begin
  -- Preserves platform-admin identity and the existing AAL2 requirement.
  perform public.assert_platform_admin();

  if p_pct is null or p_pct < 0 or p_pct > 100 then
    raise exception 'Commission must be between 0 and 100%%.'
      using errcode = 'check_violation';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'A note explaining the change is required.';
  end if;

  update public.platform_commission_configs set is_active = false where is_active;
  insert into public.platform_commission_configs(commission_pct, is_active, created_by, note)
    values (p_pct, true, auth.uid(), trim(p_note))
    returning id into v_id;
  insert into public.audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (auth.uid(), 'COMMISSION_PUBLISHED', 'commission_config', v_id,
            jsonb_build_object('pct', p_pct, 'note', trim(p_note)));
  return v_id;
end
$function$;

comment on column public.orders.platform_commission_pct is
  'Commission rate locked at order creation. The zero default is a pilot-safe fallback; the active Admin-published rate is authoritative.';

-- Security-definer RPCs are callable only by authenticated users or trusted server code.
revoke all on function public.my_service_charge() from public, anon;
grant execute on function public.my_service_charge() to authenticated, service_role;

revoke all on function public.claim_broadcast(uuid, numeric) from public, anon;
grant execute on function public.claim_broadcast(uuid, numeric) to authenticated, service_role;

revoke all on function public.admin_publish_commission(numeric, text) from public, anon;
grant execute on function public.admin_publish_commission(numeric, text) to authenticated, service_role;
