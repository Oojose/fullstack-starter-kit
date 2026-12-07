-- Extend an active withdrawal-structuring hold to new available-wallet debits.
-- Reserved order settlements and already-pending payout completion/release are intentionally left alone.

create or replace function public.ledger_post_transfer(
  p_from text,
  p_to text,
  p_amount bigint,
  p_currency text,
  p_type text,
  p_key text,
  p_order uuid default null::uuid,
  p_sourcing uuid default null::uuid,
  p_deal uuid default null::uuid,
  p_settlement uuid default null::uuid,
  p_meta jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ref uuid;
  v_bal bigint;
  v_user_id uuid;
begin
  select transaction_ref into v_ref
  from public.financial_ledger
  where idempotency_key = p_key || ':d';

  if found then return v_ref; end if;
  if p_amount <= 0 then raise exception 'Transfer amount must be positive.'; end if;
  if p_from = p_to then raise exception 'A transfer needs two different accounts.'; end if;

  -- The same profile lock is used by the withdrawal trigger. A wallet debit racing a new risk hold
  -- therefore either completes before the hold is created or observes the active hold and is rejected.
  if left(p_from, 15) = 'user_available:' then
    v_user_id := split_part(p_from, ':', 2)::uuid;
    perform 1 from public.profiles where id = v_user_id for update;

    if exists (
      select 1 from public.user_risk_flags
      where user_id = v_user_id and kind = 'withdrawal_structuring' and active
    ) then
      raise exception 'ACCOUNT_RESTRICTED: Outgoing wallet debits are paused while a potential withdrawal-structuring alert is reviewed.'
        using errcode = 'check_violation';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext(p_from));

  -- Re-check after acquiring the source-account lock so concurrent retries with the same key remain idempotent.
  select transaction_ref into v_ref
  from public.financial_ledger
  where idempotency_key = p_key || ':d';
  if found then return v_ref; end if;

  if left(p_from, 5) = 'user_' or p_from like 'escrow:%' then
    select coalesce(sum(case direction when 'credit' then amount_minor else -amount_minor end), 0)
      into v_bal
    from public.financial_ledger
    where account = p_from and currency = p_currency and status = 'posted';

    if v_bal < p_amount then
      raise exception 'Insufficient funds in %.', split_part(p_from, ':', 1)
        using errcode = 'check_violation';
    end if;
  end if;

  v_ref := gen_random_uuid();
  insert into public.financial_ledger(
    transaction_ref, account, user_id, order_id, sourcing_request_id, deal_id, settlement_id,
    entry_type, amount_minor, currency, direction, metadata, idempotency_key
  )
  values
    (v_ref, p_from, case when left(p_from, 5) = 'user_' then split_part(p_from, ':', 2)::uuid end,
      p_order, p_sourcing, p_deal, p_settlement, p_type, p_amount, p_currency, 'debit', p_meta, p_key || ':d'),
    (v_ref, p_to, case when left(p_to, 5) = 'user_' then split_part(p_to, ':', 2)::uuid end,
      p_order, p_sourcing, p_deal, p_settlement, p_type, p_amount, p_currency, 'credit', p_meta, p_key || ':c');

  return v_ref;
end;
$function$;

-- CREATE OR REPLACE preserves the existing function grants. The hold check runs inside the
-- existing security-definer ledger primitive; no RLS policies or client-side permissions are widened.
