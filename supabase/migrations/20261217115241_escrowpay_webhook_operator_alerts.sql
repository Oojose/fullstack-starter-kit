create table if not exists public.marketplace_provider_webhook_alerts (
  id uuid primary key default gen_random_uuid(),
  webhook_event_id uuid not null references public.marketplace_provider_webhook_events(id) on delete cascade,
  alert_type text not null check (alert_type in ('immediate_dispatch_failed','transaction_mismatch','retry_exhausted')),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  unique (webhook_event_id, alert_type)
);
create index if not exists idx_marketplace_provider_webhook_alerts_event_fk on public.marketplace_provider_webhook_alerts(webhook_event_id);
alter table public.marketplace_provider_webhook_alerts enable row level security;
revoke all on public.marketplace_provider_webhook_alerts from anon, authenticated;
grant all on public.marketplace_provider_webhook_alerts to service_role;
