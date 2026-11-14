-- Applied to the linked production project on 2026-11-13.
-- Adds payout-account change tracking and a 24-hour cooling-off signal.
-- Existing payout profiles retain their original created_at as the initial details_changed_at.
alter table public.payout_profiles
  add column if not exists details_changed_at timestamptz;

update public.payout_profiles
set details_changed_at = created_at
where details_changed_at is null;

alter table public.payout_profiles
  alter column details_changed_at set default now(),
  alter column details_changed_at set not null;

create or replace function public.payout_profile_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_changed boolean := false;
begin
  if tg_op = 'INSERT' then
    new.verification_status := 'unverified';
    new.verified_at := null;
    new.details_changed_at := now();
    v_changed := true;
  elsif auth.uid() is not null
    and (new.verification_status is distinct from old.verification_status
      or new.verified_at is distinct from old.verified_at) then
    raise exception 'Only TES operations can verify a payout account.'
      using errcode = 'insufficient_privilege';
  elsif new.account_identifier is distinct from old.account_identifier
     or new.account_holder_name is distinct from old.account_holder_name
     or new.bank_name is distinct from old.bank_name then
    new.verification_status := 'unverified';
    new.verified_at := null;
    new.details_changed_at := now();
    v_changed := true;
  end if;

  if v_changed then
    insert into public.notifications (user_id, event_type, title, body)
    values (
      new.user_id,
      'payment_settled',
      case when tg_op = 'INSERT'
        then 'A payout account was added'
        else 'Your payout account was changed'
      end,
      'Account ending ' ||
        right(regexp_replace(new.account_identifier, '[^0-9A-Za-z]', '', 'g'), 4) ||
        '. For your safety, withdrawals to it open after 24 hours. If this was not you, change your password and contact support now.'
    );
  end if;

  return new;
end;
$$;
