create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'expire-dispute-proposals') then
    perform cron.schedule(
      'expire-dispute-proposals',
      '*/5 * * * *',
      'select public.dispute_expire_proposals();'
    );
  end if;

  if not exists (select 1 from cron.job where jobname = 'verification-expiry-reminders') then
    perform cron.schedule(
      'verification-expiry-reminders',
      '15 2 * * *',
      'select public.verification_expire_and_remind();'
    );
  end if;
end
$$;
