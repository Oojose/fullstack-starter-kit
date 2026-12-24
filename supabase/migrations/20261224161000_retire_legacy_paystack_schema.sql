begin;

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

commit;
