-- Atomic per-order provider operation lock shared by release and refund.
alter table public.orders
  add column if not exists provider_operation_lock_id uuid,
  add column if not exists provider_operation_lock_type text,
  add column if not exists provider_operation_lock_at timestamptz;

create or replace function public.claim_marketplace_provider_operation_lock(
  p_order_id uuid, p_lock_id uuid, p_operation text
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare claimed uuid;
begin
  if p_operation not in ('release','partial_release','refund') then
    raise exception 'Unsupported provider operation';
  end if;
  update public.orders o
    set provider_operation_lock_id = p_lock_id,
        provider_operation_lock_type = p_operation,
        provider_operation_lock_at = now()
  where o.id = p_order_id
    and (
      o.provider_operation_lock_id is null
      or o.provider_operation_lock_id = p_lock_id
      or o.provider_operation_lock_at < now() - interval '15 minutes'
    )
    and not exists (
      select 1 from public.marketplace_provider_operations op
      where op.order_id = p_order_id
        and op.idempotency_key <> p_lock_id::text
        and op.status in ('processing','unknown','under_review')
    )
  returning o.provider_operation_lock_id into claimed;
  return claimed = p_lock_id;
end;
$$;

create or replace function public.release_marketplace_provider_operation_lock(
  p_order_id uuid, p_lock_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare released uuid;
begin
  update public.orders
    set provider_operation_lock_id = null,
        provider_operation_lock_type = null,
        provider_operation_lock_at = null
  where id = p_order_id and provider_operation_lock_id = p_lock_id
  returning p_lock_id into released;
  return released = p_lock_id;
end;
$$;

revoke all on function public.claim_marketplace_provider_operation_lock(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.release_marketplace_provider_operation_lock(uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_marketplace_provider_operation_lock(uuid,uuid,text) to service_role;
grant execute on function public.release_marketplace_provider_operation_lock(uuid,uuid) to service_role;

comment on column public.orders.provider_operation_lock_id is 'Atomic per-order lock shared by EscrowPay release/refund operations.';
