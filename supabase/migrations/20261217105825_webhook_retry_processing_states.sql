-- Extend the webhook inbox state machine for leased processing and operator dead-letter review.
alter table public.marketplace_provider_webhook_events
  drop constraint if exists marketplace_provider_webhook_events_processing_status_check;

alter table public.marketplace_provider_webhook_events
  add constraint marketplace_provider_webhook_events_processing_status_check
  check (processing_status in ('received','processing','processed','ignored','failed','dead_letter'));

comment on column public.marketplace_provider_webhook_events.processing_status is
  'received: retryable inbox; processing: claimed by a worker; processed/ignored: terminal success; failed: legacy terminal failure; dead_letter: retry budget exhausted and requires operator review.';
