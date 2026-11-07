-- Sending a request ("I need 50 bags of cement") must not go out twice when the person taps twice or retries on a bad connection.
-- The browser sends one `idempotencyKey` per click inside the request. The first call does the work and saves its answer in idempotency_keys (20261104120000); a repeat with the
-- same key gets that answer back and notifies nobody a second time. A call that fails saves nothing, so the same key can be retried. The original function keeps all its rules
-- and is only renamed; callers go through the new create_broadcast, which wraps it. Without a key the behaviour is exactly as before.
-- Because the whole call is one transaction, a second call that arrives while the first is still running simply waits for it, then receives its saved answer.
-- Idempotent. NOT RUN against a live database when written: apply on a Supabase branch first.

do $$ begin
  if exists (select 1 from pg_proc where proname = 'create_broadcast' and pronamespace = 'public'::regnamespace)
     and not exists (select 1 from pg_proc where proname = '_create_broadcast_core' and pronamespace = 'public'::regnamespace) then
    alter function public.create_broadcast(jsonb) rename to _create_broadcast_core;
  end if;
end $$;
revoke all on function public._create_broadcast_core(jsonb) from public, anon, authenticated;   -- reachable only through the wrapper
grant execute on function public._create_broadcast_core(jsonb) to service_role;

create or replace function public.create_broadcast(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_key text := nullif(btrim(coalesce(p->>'idempotencyKey', '')), ''); v_hash text; v_inserted int; v_saved idempotency_keys%rowtype; v_res jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if v_key is null then return public._create_broadcast_core(p); end if;
  if v_key !~ '^[A-Za-z0-9_-]{16,80}$' then raise exception 'Invalid request key.'; end if;
  v_hash := encode(sha256(convert_to((p - 'idempotencyKey')::text, 'utf8')), 'hex');

  insert into idempotency_keys (user_id, scope, key, request_hash, state) values (v_uid, 'create_broadcast', v_key, v_hash, 'in_progress') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select * into v_saved from idempotency_keys where user_id = v_uid and scope = 'create_broadcast' and key = v_key;
    if v_saved.request_hash is distinct from v_hash then raise exception 'This request key was already used for a different request.'; end if;
    return v_saved.response::jsonb;   -- always 'done': an unfinished attempt rolls back its own row
  end if;

  v_res := public._create_broadcast_core(p);
  update idempotency_keys set state = 'done', status = 200, response = v_res::text, updated_at = now() where user_id = v_uid and scope = 'create_broadcast' and key = v_key;
  return v_res;
end $$;
revoke all on function public.create_broadcast(jsonb) from public, anon;
grant execute on function public.create_broadcast(jsonb) to authenticated, service_role;

-- Checks (branch):
--   1. As a buyer: select create_broadcast('{"itemSummary":"Cement","quantity":50,"maxUnitPrice":9000,"city":"Lagos","idempotencyKey":"0123456789abcdef"}') twice -> the same id both times; one order_broadcasts row; recipients notified once.
--   2. Same key, different quantity -> "already used for a different request". A call that raises (e.g. no quantity) and is then fixed with the same key -> runs.
--   3. Without a key -> behaves as before. As another user, the same key -> a separate request (keys are per person).
-- Rollback: drop function create_broadcast(jsonb); alter function _create_broadcast_core(jsonb) rename to create_broadcast; grant execute on function create_broadcast(jsonb) to authenticated;
