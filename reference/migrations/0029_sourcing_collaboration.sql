-- 0029: Sourcing collaboration — verification session (§25), purchase evidence + reusable external sellers (§28–§32),
-- messages (§24/§36) and request rate limiting (§47). Rules mirror supabase/functions/_shared/collaboration.ts.

-- Verification sessions: add an outcome for "I need more from you", the client's note, and make "answered" explicit.
alter table sourcing_verifications drop constraint if exists sourcing_verifications_outcome_check;
alter table sourcing_verifications add constraint sourcing_verifications_outcome_check check (outcome in ('pending','verified_by_sourcer','rejected_by_sourcer','more_evidence_requested'));
alter table sourcing_verifications add column if not exists client_note text;
create unique index if not exists one_open_verification on sourcing_verifications(request_id) where client_ack = 'pending' and outcome <> 'more_evidence_requested';

-- Evidence bucket (private). Files are stored under <request id>/<uuid>-<name>; only the two parties of the request can read them.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('sourcing-evidence', 'sourcing-evidence', false, 52428800, array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm','application/pdf'])
  on conflict (id) do nothing;
create policy sourcing_evidence_read on storage.objects for select using (
  bucket_id = 'sourcing-evidence' and is_sourcing_party(((storage.foldername(name))[1])::uuid));
create policy sourcing_evidence_write on storage.objects for insert with check (
  bucket_id = 'sourcing-evidence' and is_sourcing_party(((storage.foldername(name))[1])::uuid));

-- Reusable market-seller directory: one entry per (Sourcer, name), so the same stall isn't re-typed on every purchase.
alter table external_sellers add column if not exists name_key text generated always as (lower(trim(name))) stored;
create unique index if not exists external_sellers_creator_name on external_sellers(created_by, name_key);
alter table external_purchase_evidence add column if not exists caption text, add column if not exists mime text, add column if not exists size_bytes bigint;
create unique index if not exists one_purchase_per_request on external_purchase_records(request_id);

-- Messages between the client and the Sourcer on a request. Insert only through send-sourcing-message (service role).
create table if not exists sourcing_messages (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references sourcing_requests(id) on delete cascade,
  sender_id uuid not null references profiles(id), body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists sourcing_messages_req_idx on sourcing_messages(request_id, created_at);
alter table sourcing_messages enable row level security;
create policy sourcing_messages_party on sourcing_messages for select using (is_sourcing_party(request_id));

-- Rate limiting (§47): a counter the Edge Functions consult. Sliding window over recent rows; old rows are pruned opportunistically.
create table if not exists rate_limit_events (
  id bigint generated always as identity primary key, user_id uuid not null, bucket text not null, at timestamptz not null default now()
);
create index if not exists rate_limit_events_idx on rate_limit_events(user_id, bucket, at desc);
alter table rate_limit_events enable row level security;      -- no policies: service role only
create or replace function rate_limit_hit(p_user uuid, p_bucket text, p_limit int, p_window_seconds int) returns int language plpgsql security definer set search_path = public as $$
declare v_count int; v_oldest timestamptz;
begin
  delete from rate_limit_events where at < now() - interval '1 day';
  select count(*), min(at) into v_count, v_oldest from rate_limit_events where user_id = p_user and bucket = p_bucket and at > now() - make_interval(secs => p_window_seconds);
  if v_count >= p_limit then return greatest(1, ceil(extract(epoch from (v_oldest + make_interval(secs => p_window_seconds) - now())))::int); end if;   -- seconds to wait
  insert into rate_limit_events(user_id, bucket) values (p_user, p_bucket);
  return 0;
end $$;
revoke all on function rate_limit_hit(uuid, text, int, int) from public, anon, authenticated;
