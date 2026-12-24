-- Keep webhook deduplication and transaction lookup isolated by the configured provider environment.
alter table public.marketplace_provider_webhook_events
  add column if not exists provider_environment text not null default 'test';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.marketplace_provider_webhook_events'::regclass
      and conname = 'marketplace_provider_webhook_events_provider_environment_check'
  ) then
    alter table public.marketplace_provider_webhook_events
      add constraint marketplace_provider_webhook_events_provider_environment_check
      check (provider_environment in ('test', 'live'));
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.marketplace_provider_webhook_events'::regclass
      and conname = 'marketplace_provider_webhook__provider_name_provider_event__key'
  ) then
    alter table public.marketplace_provider_webhook_events
      drop constraint marketplace_provider_webhook__provider_name_provider_event__key;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.marketplace_provider_webhook_events'::regclass
      and conname = 'marketplace_provider_webhook_events_provider_environment_event_key'
  ) then
    alter table public.marketplace_provider_webhook_events
      add constraint marketplace_provider_webhook_events_provider_environment_event_key
      unique (provider_name, provider_environment, provider_event_id);
  end if;
end
$$;

drop index if exists public.marketplace_provider_webhook_digest_fallback_uidx;
create unique index marketplace_provider_webhook_digest_environment_uidx
  on public.marketplace_provider_webhook_events(provider_name, provider_environment, payload_digest)
  where provider_event_id is null;

drop index if exists public.marketplace_provider_webhook_tx_idx;
create index marketplace_provider_webhook_tx_environment_idx
  on public.marketplace_provider_webhook_events(provider_name, provider_environment, provider_transaction_id);

create index if not exists marketplace_provider_webhook_retry_environment_idx
  on public.marketplace_provider_webhook_events(provider_name, provider_environment, next_attempt_at, received_at)
  where processing_status = 'received' and dead_lettered_at is null;
