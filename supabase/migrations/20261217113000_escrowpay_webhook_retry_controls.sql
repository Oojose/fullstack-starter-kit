-- Durable EscrowPay webhook retries and one-minute reconciliation dispatch.
alter table public.marketplace_provider_webhook_events
  add column if not exists attempt_count integer not null default 0,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists dead_lettered_at timestamptz,
  add column if not exists last_error text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'marketplace_provider_webhook_events_attempt_count_nonnegative'
      and conrelid = 'public.marketplace_provider_webhook_events'::regclass
  ) then
    alter table public.marketplace_provider_webhook_events
      add constraint marketplace_provider_webhook_events_attempt_count_nonnegative
      check (attempt_count >= 0) not valid;
  end if;
end $$;

alter table public.marketplace_provider_webhook_events
  validate constraint marketplace_provider_webhook_events_attempt_count_nonnegative;

create index if not exists marketplace_provider_webhook_retry_due_idx
  on public.marketplace_provider_webhook_events (next_attempt_at, received_at)
  where processing_status = 'received' and dead_lettered_at is null;

select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'edge-release-expired-inspections'),
  schedule := '* * * * *'
);

comment on column public.marketplace_provider_webhook_events.attempt_count is
  'Number of processing attempts; increments only when a worker successfully claims an event.';
comment on column public.marketplace_provider_webhook_events.dead_lettered_at is
  'Set when retry policy is exhausted; dead-lettered events require operator review before replay.';
