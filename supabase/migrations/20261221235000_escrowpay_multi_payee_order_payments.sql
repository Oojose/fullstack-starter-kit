-- Allow independently tracked EscrowPay transactions for each order payee and fee payer.
-- Existing single-payee payment rows are unaffected because they have no payee_role metadata.

create unique index if not exists payments_escrowpay_order_payee_role_payer_uidx
  on public.payments (
    order_id,
    provider_environment,
    payer_id,
    (provider_metadata ->> 'payee_role')
  )
  where provider_name = 'escrowpay'
    and payment_model = 'escrowpay_marketplace'
    and provider_metadata ? 'payee_role';

create index if not exists payments_escrowpay_order_payee_lookup_idx
  on public.payments (order_id, created_at)
  where provider_name = 'escrowpay'
    and payment_model = 'escrowpay_marketplace'
    and provider_metadata ? 'payee_role';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.payments'::regclass
      and conname = 'payments_escrowpay_payee_role_check'
  ) then
    alter table public.payments
      add constraint payments_escrowpay_payee_role_check
      check (
        provider_name <> 'escrowpay'
        or payment_model <> 'escrowpay_marketplace'
        or not (provider_metadata ? 'payee_role')
        or provider_metadata ->> 'payee_role' in (
          'seller', 'deal_agent', 'delivery_agent', 'platform'
        )
      ) not valid;
  end if;
end
$$;

alter table public.payments
  validate constraint payments_escrowpay_payee_role_check;

comment on index public.payments_escrowpay_order_payee_role_payer_uidx is
  'Prevents duplicate active EscrowPay payee transactions for the same order, payee role and payer.';
