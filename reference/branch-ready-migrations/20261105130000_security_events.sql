-- Security events: webhook signature failures, large withdrawals, unusual payout volume. Written only by Edge Functions (service role); read by platform admins.
-- Append-only like the audit log. `notified_at` records which events also produced a message to the operators (so repeats inside the window stay quiet).
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

create table if not exists security_events (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('webhook_signature_failed', 'large_withdrawal', 'payout_volume_spike')),
  severity text not null check (severity in ('warning', 'critical')),
  detail jsonb not null default '{}',
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
GRANT SELECT ON public.security_events TO authenticated;
GRANT ALL ON public.security_events TO service_role;

create index if not exists security_events_type_idx on security_events (type, created_at desc);

alter table security_events enable row level security;
drop policy if exists security_events_admin_read on security_events;
create policy security_events_admin_read on security_events for select using (exists (select 1 from profiles p where p.id = auth.uid() and p.is_platform_admin));

drop trigger if exists security_events_append_only on security_events;
create trigger security_events_append_only before update or delete on security_events for each row execute function block_ledger_mutation();
drop trigger if exists security_events_no_truncate on security_events;
create trigger security_events_no_truncate before truncate on security_events for each statement execute function block_ledger_truncate();
revoke update, delete, truncate on security_events from anon, authenticated, service_role;
revoke insert on security_events from anon, authenticated;

-- Checks (branch): as a normal user select * from security_events -> no rows; as an admin -> rows; update/delete/truncate -> "security_events is append-only".
-- Rollback: drop table security_events;
