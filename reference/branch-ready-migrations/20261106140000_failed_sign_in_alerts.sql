-- Failed sign-ins, recorded by TES so they can raise an alert (Supabase Auth only logs them in its own logs).
-- Supabase Auth calls hook_password_verification_attempt on every password check; wrong passwords for a real account are stored here.
-- The check-failed-sign-ins job (cron, every 5 minutes) turns a burst (5 in 10 minutes on one account) into one security event and marks those rows reported.
-- Wrong passwords for an email that has no account are not recorded (Auth passes no user id for them); Auth's own rate limits and CAPTCHA cover those.
-- Idempotent. NOT RUN against a live database: apply on a Supabase branch first. The hook only fires once you enable it (Authentication -> Hooks -> Password verification attempt -> this function; a paid-plan Auth feature).

create table if not exists failed_sign_in_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  at timestamptz not null default now(),
  reported_at timestamptz
);
GRANT ALL ON public.failed_sign_in_attempts TO service_role;

create index if not exists failed_sign_in_attempts_user_idx on failed_sign_in_attempts (user_id, at desc);
create index if not exists failed_sign_in_attempts_open_idx on failed_sign_in_attempts (at desc) where reported_at is null;
alter table failed_sign_in_attempts enable row level security;     -- no policies: nobody reads or writes it through the API
revoke all on failed_sign_in_attempts from anon, authenticated;

alter table security_events drop constraint if exists security_events_type_check;
alter table security_events add constraint security_events_type_check
  check (type in ('webhook_signature_failed', 'large_withdrawal', 'payout_volume_spike', 'repeated_failed_sign_ins'));

-- Must never block a sign-in: any problem while recording is swallowed and the attempt goes on to Auth's normal decision.
create or replace function hook_password_verification_attempt(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if event ->> 'valid' = 'false' and event ->> 'user_id' is not null then
    begin
      insert into failed_sign_in_attempts (user_id) values ((event ->> 'user_id')::uuid);
    exception when others then
      null;
    end;
  end if;
  return jsonb_build_object('decision', 'continue');
end $$;
revoke all on function hook_password_verification_attempt(jsonb) from public, anon, authenticated;
grant execute on function hook_password_verification_attempt(jsonb) to supabase_auth_admin;

-- Checks (branch):
--   1. Enable the hook in the dashboard, then sign in with a wrong password for a real test account: select * from failed_sign_in_attempts; -> one row. A correct sign-in adds none.
--   2. As a normal user: select * from failed_sign_in_attempts; -> permission denied.
--   3. Five wrong passwords, then run the check-failed-sign-ins job: one repeated_failed_sign_ins row in security_events; the five attempts now have reported_at set.
-- Rollback: disable the hook in the dashboard; drop function hook_password_verification_attempt(jsonb); drop table failed_sign_in_attempts; restore the old type check without 'repeated_failed_sign_ins' (delete such rows first is NOT possible: security_events is append-only, so leave the check as is).
