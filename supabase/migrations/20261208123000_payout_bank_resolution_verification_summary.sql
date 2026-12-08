-- Free-first payout verification: a bank's free account-name resolution is sufficient to verify
-- the destination account belongs to the signed-in profile name. It does NOT verify identity/KYC.
-- Never let this payout check imply BVN/NIN, AML or legal identity verification.
create or replace function public.verification_summary(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select jsonb_build_object(
    'account_created', true,
    'contact_verified', exists (
      select 1 from public.verification_checks
      where user_id = p_user and check_type = 'contact' and status = 'passed'
        and (expires_at is null or expires_at > now())
    ),
    'identity_verified', exists (
      select 1 from public.verification_checks
      where user_id = p_user and check_type = 'identity' and status = 'passed'
        and (expires_at is null or expires_at > now())
    ),
    'business_verified', exists (
      select 1 from public.verification_checks
      where user_id = p_user and check_type = 'business' and status = 'passed'
        and (expires_at is null or expires_at > now())
    ),
    'aml_screened', exists (
      select 1 from public.verification_checks
      where user_id = p_user and check_type = 'aml' and status = 'passed'
        and (expires_at is null or expires_at > now())
    ),
    'role_credentials_verified', exists (
      select 1 from public.verification_checks
      where user_id = p_user and check_type = 'role_credential' and status = 'passed'
        and (expires_at is null or expires_at > now())
    ),
    'payout_verified', exists (
      select 1 from public.payout_profiles
      where user_id = p_user and verification_status = 'verified'
    ) or exists (
      select 1 from public.verification_checks
      where user_id = p_user and check_type = 'payout' and status = 'passed'
        and (expires_at is null or expires_at > now())
    )
  )
$function$;
revoke all on function public.verification_summary(uuid) from public, anon, authenticated;
grant execute on function public.verification_summary(uuid) to service_role;
