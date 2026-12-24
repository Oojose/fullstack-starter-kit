-- Retire only the client/admin RPCs that implement the old wallet deposit,
-- balance and withdrawal screens. Historical ledger rows and compliance
-- controls remain intact; no CASCADE is used.
drop function if exists public.wallet_summary();
drop function if exists public.payment_ops_overview();
drop function if exists public.deposit_decide(uuid, boolean, text);
drop function if exists public.deposit_list_held(integer);
drop function if exists public.deposit_reconciliation(timestamptz, timestamptz);
drop function if exists public.admin_list_withdrawals(text, integer, integer);
drop function if exists public.my_withdrawal_tier_facts();

-- Keep admin_list_withdrawal_structuring_flags and
-- admin_resolve_withdrawal_structuring_flag: these are restricted audit/risk
-- review controls, not payout execution. Keep withdrawal_tier_facts and its
-- guards as defense in depth. Keep the ledger, order settlement and
-- reconcile-ledger functions untouched.

-- Remove unused Paystack subaccount and transporter off-platform payout columns.
-- The production database contains zero rows using these fields, and no
-- database function/view/trigger depends on them.
alter table public.seller_profiles
  drop column if exists paystack_subaccount_code,
  drop column if exists paystack_subaccount_verified_at;

alter table public.orders
  drop column if exists agent_payout_withdrawal_id,
  drop column if exists agent_payout_note;

alter table public.payments
  drop column if exists paystack_subaccount_code,
  drop column if exists paystack_reference;

alter table public.payments
  drop constraint if exists payments_payment_model_check,
  add constraint payments_payment_model_check
    check (payment_model = any (array['legacy'::text, 'escrowpay_marketplace'::text])),
  add constraint payments_provider_name_check
    check (provider_name = any (array['legacy'::text, 'escrowpay'::text]));

-- The one-row auto-payout configuration is no longer read by any application,
-- Edge Function, database function, view or trigger.
drop table if exists public.auto_payout_config;

-- Retire disabled Paystack/unsupported method rows and expose only the
-- provider-documented NGN bank-transfer rail in the current test environment.
delete from public.country_payment_methods
where provider in ('paystack', 'none');

insert into public.country_payment_methods
  (country, method, provider, currency, enabled, min_minor, max_minor)
values
  ('NG', 'bank_transfer', 'escrowpay', 'NGN', true, null, null)
on conflict (country, method, provider) do update
set currency = excluded.currency,
    enabled = excluded.enabled,
    min_minor = excluded.min_minor,
    max_minor = excluded.max_minor;
