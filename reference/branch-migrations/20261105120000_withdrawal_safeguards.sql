-- Withdrawal safeguards: remember when a payout account was added or its details changed (the function refuses withdrawals for a cooling-off period afterwards),
-- and tell the owner straight away when it happens, so a hijacked account is noticed before money can move.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

alter table payout_profiles add column if not exists details_changed_at timestamptz;
update payout_profiles set details_changed_at = created_at where details_changed_at is null;   -- existing accounts are not put into a cooling-off period by this migration
alter table payout_profiles alter column details_changed_at set default now();
alter table payout_profiles alter column details_changed_at set not null;

-- The existing guard (owner can never verify their own account; changing the account clears verification) plus the new timestamp and alert.
create or replace function payout_profile_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare v_changed boolean := false;
begin
  if tg_op = 'INSERT' then
    new.verification_status := 'unverified'; new.verified_at := null; new.details_changed_at := now(); v_changed := true;
  elsif auth.uid() is not null and (new.verification_status is distinct from old.verification_status or new.verified_at is distinct from old.verified_at) then
    raise exception 'Only TES operations can verify a payout account.' using errcode = 'insufficient_privilege';
  elsif new.account_identifier is distinct from old.account_identifier or new.account_holder_name is distinct from old.account_holder_name or new.bank_name is distinct from old.bank_name then
    new.verification_status := 'unverified'; new.verified_at := null;       -- changing the account re-triggers verification
    new.details_changed_at := now(); v_changed := true;
  end if;
  if v_changed then
    insert into notifications (user_id, event_type, title, body)
    values (new.user_id, 'payment_settled', case when tg_op = 'INSERT' then 'A payout account was added' else 'Your payout account was changed' end,
            'Account ending ' || right(regexp_replace(new.account_identifier, '[^0-9A-Za-z]', '', 'g'), 4) || '. For your safety, withdrawals to it open after 24 hours. If this was not you, change your password and contact support now.');
  end if;
  return new;
end $$;

-- Checks (branch):
--   1. Add a payout account: details_changed_at = now(); the owner gets a "payout account was added" alert.
--   2. Change the account number or bank: verification_status back to 'unverified', details_changed_at = now(), a "changed" alert.
--   3. Change only is_default or recipient_code: no new alert, details_changed_at unchanged.
--   4. Withdraw inside 24 hours -> "cooling_off"; after 24 hours, or with WITHDRAWAL_COOLING_OFF_HOURS=0 -> allowed.
-- Rollback: restore the previous payout_profile_guard() from 0023 (and drop the details_changed_at column if you no longer want it).
