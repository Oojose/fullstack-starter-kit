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

-- This legacy status RPC has no remaining app caller. Delivery-fee status is now
-- read from provider-confirmed EscrowPay payment rows by the active order panel.
drop function if exists public.order_transporter_payout(uuid);

-- Remove the automatic bank-payout switch. The EscrowPay delivery-fee payment
-- remains separate from seller releases; no transporter bank transfer is triggered.
alter table public.agent_profiles drop column if exists auto_payout;

commit;
