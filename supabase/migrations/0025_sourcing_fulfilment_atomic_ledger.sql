-- 0025: sourcing fulfilment (purchase -> delivery -> receipt -> settlement) + an ATOMIC multi-transfer ledger call.

-- Settling a sourcing request moves money to several parties at once. Posting them one RPC at a time could leave a half-settled
-- request if the connection dropped midway; this wraps them in ONE function (= one transaction). Still idempotent per key.
create or replace function ledger_post_batch(p_transfers jsonb) returns int language plpgsql security definer set search_path = public as $$
declare t jsonb; n int := 0;
begin
  for t in select * from jsonb_array_elements(p_transfers) loop
    perform ledger_post_transfer(t->>'from', t->>'to', (t->>'amount')::bigint, t->>'currency', t->>'type', t->>'key',
      nullif(t->>'order','')::uuid, nullif(t->>'sourcing','')::uuid, null, null, coalesce(t->'meta', '{}'::jsonb));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function ledger_post_batch(jsonb) from public, anon, authenticated;

alter table sourcing_requests
  add column if not exists actual_goods_minor bigint check (actual_goods_minor >= 0),
  add column if not exists purchased_at timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists quoted_goods_minor bigint,
  add column if not exists quoted_sourcer_fee_minor bigint,
  add column if not exists quoted_delivery_fee_minor bigint,
  add column if not exists quoted_platform_fee_minor bigint,
  add column if not exists escrow_minor bigint;

-- One purchase record per request: the Sourcer records what they ACTUALLY paid; it can be corrected only by ops.
create unique index if not exists external_purchase_one_per_request on external_purchase_records(request_id);
