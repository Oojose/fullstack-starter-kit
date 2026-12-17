alter table public.orders add column if not exists fulfillment_type text;
alter table public.orders drop constraint if exists orders_fulfillment_type_check;
alter table public.orders add constraint orders_fulfillment_type_check
  check (fulfillment_type is null or fulfillment_type in ('pickup','seller_delivery'));
comment on column public.orders.fulfillment_type is 'Explicit checkout fulfilment contract: pickup or seller_delivery. NULL legacy orders are not eligible for EscrowPay checkout.';
