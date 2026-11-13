-- Append-only security events written by trusted Edge Functions.
create table if not exists public.security_events (
 id uuid primary key default gen_random_uuid(),
 type text not null check (type in ('webhook_signature_failed','large_withdrawal','payout_volume_spike')),
 severity text not null check (severity in ('warning','critical')),
 detail jsonb not null default '{}',
 notified_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists security_events_type_idx on public.security_events(type,created_at desc);
alter table public.security_events enable row level security;
drop policy if exists security_events_admin_read on public.security_events;
create policy security_events_admin_read on public.security_events for select using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_platform_admin)
);
drop trigger if exists security_events_append_only on public.security_events;
create trigger security_events_append_only before update or delete on public.security_events for each row execute function public.block_ledger_mutation();
drop trigger if exists security_events_no_truncate on public.security_events;
create trigger security_events_no_truncate before truncate on public.security_events for each statement execute function public.block_ledger_truncate();
revoke update,delete,truncate on public.security_events from anon,authenticated,service_role;
revoke insert on public.security_events from anon,authenticated;