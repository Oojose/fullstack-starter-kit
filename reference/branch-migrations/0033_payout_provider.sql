-- 0033 — payout provider plumbing (spec §13). Money still only leaves through ledger holds + a signed provider webhook.
alter table payout_profiles add column if not exists provider_recipient_code text;
alter table withdrawal_requests add column if not exists provider_status text, add column if not exists updated_at timestamptz not null default now();
-- Only the service role writes provider fields; the owner policy on payout_profiles is "for all", so lock the column.
create or replace function payout_provider_field_guard() returns trigger language plpgsql as $$
begin
  if new.provider_recipient_code is distinct from old.provider_recipient_code and coalesce(auth.role(), 'service_role') <> 'service_role' then
    raise exception 'The payout recipient can only be set by the server.';
  end if;
  -- changing the account details invalidates the provider recipient
  if (new.account_identifier, new.bank_name, new.account_holder_name) is distinct from (old.account_identifier, old.bank_name, old.account_holder_name) then
    new.provider_recipient_code := null;
  end if;
  return new;
end $$;
drop trigger if exists payout_provider_field_guard on payout_profiles;
create trigger payout_provider_field_guard before update on payout_profiles for each row execute function payout_provider_field_guard();
create index if not exists withdrawal_requests_status_idx on withdrawal_requests(status, requested_at);
