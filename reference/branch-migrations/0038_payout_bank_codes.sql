-- 0038: what a real bank payout needs on the payout account, with the same "owner can't set trust fields" protection as verification.
--   bank_code      the provider's code for the bank (chosen from the provider's list — a free-text bank name can't be paid)
--   recipient_code the provider's id for "this verified account". SERVER-ONLY: if an owner could set it, they could point their own payout
--                  account at someone else's recipient and redirect a withdrawal.
-- This replaces the earlier provider_recipient_code column / guard from 0033 (same idea, one column, one guard).
alter table payout_profiles add column if not exists bank_code text check (bank_code is null or bank_code ~ '^[0-9A-Za-z]{2,12}$');
alter table payout_profiles add column if not exists recipient_code text;
update payout_profiles set recipient_code = provider_recipient_code where recipient_code is null and provider_recipient_code is not null;

drop trigger if exists payout_provider_field_guard on payout_profiles;
drop function if exists payout_provider_field_guard();
alter table payout_profiles drop column if exists provider_recipient_code;

create or replace function payout_recipient_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then                                   -- an end user (not the service role)
    if tg_op = 'INSERT' then new.recipient_code := null;
    elsif new.recipient_code is distinct from old.recipient_code then raise exception 'recipient_code is set by the server only.' using errcode = 'insufficient_privilege';
    elsif new.bank_code is distinct from old.bank_code or new.account_identifier is distinct from old.account_identifier then
      new.recipient_code := null;                                  -- changing the bank or number invalidates the provider's recipient: it must be re-created
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payout_recipient_guard_trg on payout_profiles;
create trigger payout_recipient_guard_trg before insert or update on payout_profiles for each row execute function payout_recipient_guard();
