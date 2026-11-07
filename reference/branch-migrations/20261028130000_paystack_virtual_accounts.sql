-- Paystack dedicated virtual accounts (NGN bank-transfer deposits): the minimum schema additions on top of 0051.
-- Additive and idempotent. Nothing is dropped or rewritten; RLS is unchanged (owner can SELECT their own row, only the
-- service role writes). Requires 0051 (virtual_accounts, wallet_deposits, deposit_record) to be applied first.

alter table virtual_accounts
  add column if not exists provider_customer_code text,                 -- Paystack customer (CUS_...), saved BEFORE any later step so every webhook maps to exactly one TES user
  add column if not exists provider_account_id text,                    -- Paystack's id for the dedicated account
  add column if not exists bank_slug text,
  add column if not exists validation_status text not null default 'not_required'
    check (validation_status in ('not_required', 'pending', 'passed', 'failed')),   -- Paystack customer validation (BVN + bank account), required for Nigerian financial/general services
  add column if not exists failure_reason text,                         -- shown to the owner: an actionable explanation, never a raw provider payload
  add column if not exists consent_at timestamptz,                      -- customer's express consent to create an account from their personal details
  add column if not exists consent_version text,
  add column if not exists requested_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- One account number belongs to exactly one TES user; one provider customer belongs to exactly one TES user.
create unique index if not exists virtual_accounts_provider_account_uq on virtual_accounts (provider, account_number) where account_number is not null;
create unique index if not exists virtual_accounts_provider_customer_uq on virtual_accounts (provider, provider_customer_code) where provider_customer_code is not null;
-- An active row must carry the details that deposits are matched on.
do $$ begin
  alter table virtual_accounts add constraint virtual_accounts_active_has_number check (status <> 'active' or (account_number is not null and provider_customer_code is not null));
exception when duplicate_object then null; end $$;

-- Operational view for finance operators: payment statuses and the conditions that need a human. Read-only; staff only.
create or replace function payment_ops_overview() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_staff(array['finance_operator']);
  return jsonb_build_object(
    'generated_at', now(),
    'held_deposits', jsonb_build_object(
      'count', (select count(*) from wallet_deposits where status = 'held'),
      'oldest_at', (select min(created_at) from wallet_deposits where status = 'held')),
    'stuck_withdrawals', jsonb_build_object(
      'count', (select count(*) from withdrawal_requests where status in ('requested', 'processing') and coalesce(processed_at, requested_at) < now() - interval '30 minutes')),
    'withdrawals_in_motion', (select count(*) from withdrawal_requests where status in ('requested', 'processing')),
    'virtual_accounts', jsonb_build_object(
      'active', (select count(*) from virtual_accounts where status = 'active'),
      'requested_over_30_min', (select count(*) from virtual_accounts where status = 'requested' and coalesce(requested_at, created_at) < now() - interval '30 minutes'),
      'failed_last_24h', (select count(*) from virtual_accounts where status = 'failed' and updated_at > now() - interval '24 hours')),
    'credited_without_ledger_entry', (select count(*) from wallet_deposits d where d.status = 'credited'
      and not exists (select 1 from financial_ledger l where l.idempotency_key = 'deposit:' || d.provider || ':' || d.provider_ref || ':c')),
    'webhook_outcomes_last_24h', (select coalesce(jsonb_object_agg(outcome, n), '{}'::jsonb) from (select outcome, count(*) n from payment_webhook_events where received_at > now() - interval '24 hours' group by outcome) o),
    'payment_alerts_last_24h', (select count(*) from audit_log where action = 'PAYMENT_ALERT' and created_at > now() - interval '24 hours'));
end $$;
revoke all on function payment_ops_overview() from public, anon;
grant execute on function payment_ops_overview() to authenticated;
