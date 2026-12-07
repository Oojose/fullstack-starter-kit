-- Require identity verification above NGN 50,000 in a rolling 24-hour window.
-- Keep payout-account verification mandatory for every withdrawal.
-- Database trigger is authoritative and serializes per-user requests to prevent concurrent split-withdrawal bypasses.

alter table public.user_risk_flags
  alter column created_by drop not null,
  add column if not exists source text not null default 'admin',
  add column if not exists resolved_at timestamptz;

alter table public.user_risk_flags
  drop constraint if exists user_risk_flags_kind_check;
alter table public.user_risk_flags
  add constraint user_risk_flags_kind_check
  check (kind = any (array[
    'fraud_finding', 'collusion_suspected', 'abuse', 'other',
    'withdrawal_structuring'
  ]::text[]));

alter table public.user_risk_flags
  drop constraint if exists user_risk_flags_source_check;
alter table public.user_risk_flags
  add constraint user_risk_flags_source_check
  check (source = any (array['admin', 'automated']::text[]));

alter table public.security_events
  drop constraint if exists security_events_type_check;
alter table public.security_events
  add constraint security_events_type_check
  check (type = any (array[
    'webhook_signature_failed', 'large_withdrawal', 'payout_volume_spike',
    'repeated_failed_sign_ins', 'ledger_mismatch', 'ledger_attention',
    'withdrawal_structuring'
  ]::text[]));

create index if not exists withdrawal_requests_user_currency_window_idx
  on public.withdrawal_requests (user_id, currency, requested_at desc)
  where status in ('requested', 'processing', 'completed');

create index if not exists user_risk_flags_withdrawal_hold_idx
  on public.user_risk_flags (user_id, created_at desc)
  where kind = 'withdrawal_structuring' and active;

-- Identity is deliberately not required for low-value withdrawals. Payout ownership remains mandatory.
-- The trigger below adds identity (and business verification for business cases) once the rolling total exceeds NGN 50,000.
update public.verification_policies
set capabilities = jsonb_set(capabilities, '{withdraw}', '["payout"]'::jsonb, true)
where country = 'NG'
  and capabilities ? 'withdraw';

create or replace function public.enforce_withdrawal_threshold_and_structuring()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_threshold_minor constant bigint := 5000000; -- NGN 50,000 in kobo
  v_prior_total numeric := 0;
  v_prior_count bigint := 0;
  v_prior_all_below boolean := true;
  v_prior_identity_denials bigint := 0;
  v_projected_total numeric := 0;
  v_identity_verified boolean := false;
  v_business_verified boolean := false;
  v_subject_type text := 'individual';
  v_recently_reviewed boolean := false;
  v_note text;
  v_reason text;
begin
  -- The current production payout route supports NGN only. Leave other currencies to their own configured policy.
  if new.currency <> 'NGN' then
    return new;
  end if;

  -- Serialize requests for this account. This makes the rolling-total check race-safe even when requests arrive concurrently.
  perform 1 from public.profiles where id = new.user_id for update;
  if not found then
    new.status := 'rejected';
    new.failure_reason := 'withdrawal_account_unavailable: This account cannot withdraw right now.';
    return new;
  end if;

  -- A live structuring hold blocks every further withdrawal until an MFA-protected admin review resolves it.
  if exists (
    select 1 from public.user_risk_flags
    where user_id = new.user_id and kind = 'withdrawal_structuring' and active
  ) then
    new.status := 'rejected';
    new.failure_reason := 'withdrawal_structuring_hold: Withdrawals are temporarily restricted while a potential structuring alert is reviewed. Contact TES support.';
    return new;
  end if;

  select
    coalesce(sum(w.amount_minor), 0),
    count(*),
    coalesce(bool_and(w.amount_minor <= v_threshold_minor), true)
  into v_prior_total, v_prior_count, v_prior_all_below
  from public.withdrawal_requests w
  where w.user_id = new.user_id
    and w.currency = new.currency
    and w.requested_at >= now() - interval '24 hours'
    and w.status in ('requested', 'processing', 'completed');

  select count(*)
    into v_prior_identity_denials
  from public.withdrawal_requests w
  where w.user_id = new.user_id
    and w.currency = new.currency
    and w.requested_at >= now() - interval '24 hours'
    and w.status = 'rejected'
    and w.failure_reason like 'identity_verification_required:%';

  select exists (
    select 1 from public.user_risk_flags f
    where f.user_id = new.user_id
      and f.kind = 'withdrawal_structuring'
      and not f.active
      and f.resolved_at > now() - interval '24 hours'
  ) into v_recently_reviewed;

  v_projected_total := v_prior_total + new.amount_minor;

  select coalesce((public.verification_summary(new.user_id)->>'identity_verified')::boolean, false)
    into v_identity_verified;

  select coalesce((
    select c.subject_type
    from public.verification_cases c
    join public.profiles p on p.id = c.user_id and p.role::text = c.role
    where c.user_id = new.user_id and c.stage <> 'rejected'
    order by c.created_at desc
    limit 1
  ), 'individual') into v_subject_type;

  if v_subject_type = 'business' then
    select coalesce((public.verification_summary(new.user_id)->>'business_verified')::boolean, false)
      into v_business_verified;
  else
    v_business_verified := true;
  end if;

  -- Structuring signal: multiple individually sub-threshold withdrawals crossing the limit,
  -- after either three or more actual requests, or a prior identity-required refusal that the user tried to bypass.
  -- One ordinary crossing is met with a verification requirement, not an automatic fraud finding.
  if v_projected_total > v_threshold_minor
     and new.amount_minor <= v_threshold_minor
     and v_prior_all_below
     and v_prior_count >= 2
     and not v_recently_reviewed then
    v_note := format(
      'Automated withdrawal structuring alert: %s NGN in the rolling 24-hour window across %s sub-threshold withdrawals. Further withdrawals are held pending compliance review.',
      (v_projected_total / 100)::numeric(20,2),
      v_prior_count + 1
    );

    insert into public.user_risk_flags (user_id, kind, note, active, created_by, source)
    values (new.user_id, 'withdrawal_structuring', v_note, true, null, 'automated');

    insert into public.security_events (type, severity, detail)
    values (
      'withdrawal_structuring',
      'critical',
      jsonb_build_object(
        'user_id', new.user_id,
        'currency', new.currency,
        'rolling_total_minor', v_projected_total,
        'threshold_minor', v_threshold_minor,
        'withdrawal_count', v_prior_count + 1,
        'source', 'enforce_withdrawal_threshold_and_structuring'
      )
    );

    insert into public.audit_log (actor_user_id, action, entity_type, entity_id, after_state, metadata)
    values (
      null,
      'WITHDRAWAL_STRUCTURING_HOLD_CREATED',
      'profile',
      new.user_id,
      jsonb_build_object('active', true, 'rolling_total_minor', v_projected_total, 'currency', new.currency),
      jsonb_build_object('source', 'automated', 'withdrawal_id', new.id)
    );

    new.status := 'rejected';
    new.failure_reason := 'withdrawal_structuring_hold: Multiple smaller withdrawals crossed the NGN 50,000 rolling 24-hour threshold. Withdrawals are restricted pending compliance review.';
    return new;
  end if;

  -- A prior refusal followed by another sub-threshold attempt to cross the threshold is a deliberate bypass signal.
  if v_projected_total > v_threshold_minor
     and new.amount_minor <= v_threshold_minor
     and v_prior_all_below
     and v_prior_identity_denials > 0
     and (not v_identity_verified or not v_business_verified)
     and not v_recently_reviewed then
    v_note := format(
      'Automated withdrawal structuring alert: another sub-threshold withdrawal was attempted after an identity-verification refusal. Rolling total would be %s NGN.',
      (v_projected_total / 100)::numeric(20,2)
    );

    insert into public.user_risk_flags (user_id, kind, note, active, created_by, source)
    values (new.user_id, 'withdrawal_structuring', v_note, true, null, 'automated');

    insert into public.security_events (type, severity, detail)
    values (
      'withdrawal_structuring',
      'critical',
      jsonb_build_object(
        'user_id', new.user_id,
        'currency', new.currency,
        'rolling_total_minor', v_projected_total,
        'threshold_minor', v_threshold_minor,
        'prior_identity_denials', v_prior_identity_denials,
        'source', 'enforce_withdrawal_threshold_and_structuring'
      )
    );

    insert into public.audit_log (actor_user_id, action, entity_type, entity_id, after_state, metadata)
    values (
      null,
      'WITHDRAWAL_STRUCTURING_HOLD_CREATED',
      'profile',
      new.user_id,
      jsonb_build_object('active', true, 'rolling_total_minor', v_projected_total, 'currency', new.currency),
      jsonb_build_object('source', 'automated', 'withdrawal_id', new.id, 'reason', 'repeat_after_verification_refusal')
    );

    new.status := 'rejected';
    new.failure_reason := 'withdrawal_structuring_hold: A further smaller withdrawal was attempted after identity verification was required. Withdrawals are restricted pending compliance review.';
    return new;
  end if;

  -- Strictly greater than NGN 50,000: the single transfer or rolling 24-hour total requires identity verification.
  if v_projected_total > v_threshold_minor
     and (not v_identity_verified or not v_business_verified) then
    v_reason := 'Identity verification is required before the total withdrawn in a rolling 24-hour period can exceed NGN 50,000.';
    if v_subject_type = 'business' and not v_business_verified then
      v_reason := v_reason || ' Business verification is also required for this business account.';
    end if;

    insert into public.audit_log (actor_user_id, action, entity_type, entity_id, after_state, metadata)
    values (
      new.user_id,
      'WITHDRAWAL_VERIFICATION_REQUIRED',
      'withdrawal',
      new.id,
      jsonb_build_object('amount_minor', new.amount_minor, 'rolling_total_minor', v_projected_total, 'currency', new.currency),
      jsonb_build_object('threshold_minor', v_threshold_minor, 'reason', 'high_value_withdrawal')
    );

    new.status := 'rejected';
    new.failure_reason := 'identity_verification_required: ' || v_reason;
    return new;
  end if;

  return new;
end;
$function$;

drop trigger if exists withdrawal_threshold_and_structuring_guard on public.withdrawal_requests;
create trigger withdrawal_threshold_and_structuring_guard
before insert on public.withdrawal_requests
for each row execute function public.enforce_withdrawal_threshold_and_structuring();

revoke all on function public.enforce_withdrawal_threshold_and_structuring() from public, anon, authenticated, service_role;

-- Admin list and resolution are both server-enforced. assert_platform_admin() requires a current AAL2 session.
create or replace function public.admin_list_withdrawal_structuring_flags()
returns table (
  flag_id uuid,
  user_id uuid,
  user_name text,
  note text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_platform_admin();
  return query
    select f.id, f.user_id, p.display_name, f.note, f.created_at
    from public.user_risk_flags f
    join public.profiles p on p.id = f.user_id
    where f.kind = 'withdrawal_structuring' and f.active
    order by f.created_at desc;
end;
$function$;

create or replace function public.admin_resolve_withdrawal_structuring_flag(p_flag uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user uuid;
  v_before jsonb;
begin
  perform public.assert_platform_admin();
  if char_length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'A review note of at least five characters is required.';
  end if;

  update public.user_risk_flags
  set active = false, resolved_at = now()
  where id = p_flag and kind = 'withdrawal_structuring' and active
  returning user_id, jsonb_build_object('active', true, 'kind', kind, 'note', note)
  into v_user, v_before;

  if not found then
    raise exception 'This withdrawal hold is no longer active.';
  end if;

  insert into public.audit_log (actor_user_id, action, entity_type, entity_id, before_state, after_state, metadata)
  values (
    auth.uid(),
    'WITHDRAWAL_STRUCTURING_HOLD_RESOLVED',
    'user_risk_flag',
    p_flag,
    v_before,
    jsonb_build_object('active', false, 'review_note', trim(p_note)),
    jsonb_build_object('user_id', v_user, 'resolved_by', auth.uid())
  );
end;
$function$;

revoke all on function public.admin_list_withdrawal_structuring_flags() from public, anon;
grant execute on function public.admin_list_withdrawal_structuring_flags() to authenticated;
revoke all on function public.admin_resolve_withdrawal_structuring_flag(uuid, text) from public, anon;
grant execute on function public.admin_resolve_withdrawal_structuring_flag(uuid, text) to authenticated;

-- The trigger is the authoritative gate. RLS, existing ledger RPC grants, MFA checks and payout settlement flows are unchanged.
