-- P1: bind EscrowPay onboarding consent to the authenticated identity and close direct money-table writes.
create table if not exists public.marketplace_provider_consent_records (
  consent_reference uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_name text not null check (provider_name = 'escrowpay'),
  consent_scope text not null check (consent_scope = 'identity_verification'),
  consent_version text not null,
  identity_type text not null check (identity_type in ('nin','bvn','business_registration')),
  authenticated_email text not null,
  accepted_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists marketplace_provider_consent_user_created_idx
  on public.marketplace_provider_consent_records (user_id, created_at desc);
alter table public.marketplace_provider_consent_records enable row level security;
revoke all on public.marketplace_provider_consent_records from anon, authenticated;
grant all on public.marketplace_provider_consent_records to service_role;

-- These records are written by trusted Edge Functions only. RLS remains enabled;
-- authenticated clients retain SELECT through the existing owner/participant policies.
revoke insert, update, delete, truncate, references, trigger
  on public.financial_ledger, public.payments, public.withdrawal_requests
  from anon, authenticated;
grant select on public.financial_ledger, public.payments, public.withdrawal_requests to authenticated;

-- Make the shared sliding-window limiter safe under concurrent requests.
create or replace function public.rate_limit_hit(
  p_user uuid, p_bucket text, p_limit integer, p_window_seconds integer
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_count integer;
  v_oldest timestamptz;
begin
  if p_user is null or p_bucket is null or length(trim(p_bucket)) = 0
     or p_limit < 1 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate-limit arguments.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_bucket, 0));
  delete from public.rate_limit_events where at < now() - interval '1 day';
  select count(*), min(at) into v_count, v_oldest
    from public.rate_limit_events
    where user_id = p_user and bucket = p_bucket
      and at > now() - make_interval(secs => p_window_seconds);
  if v_count >= p_limit then
    return greatest(1, ceil(extract(epoch from (v_oldest + make_interval(secs => p_window_seconds) - now())))::integer);
  end if;
  insert into public.rate_limit_events(user_id, bucket) values (p_user, p_bucket);
  return 0;
end
$function$;

revoke all on function public.rate_limit_hit(uuid,text,integer,integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(uuid,text,integer,integer) to service_role;
