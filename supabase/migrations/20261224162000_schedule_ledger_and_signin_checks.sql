-- Extend the Vault-backed cron wrapper to the existing ledger and failed-sign-in
-- maintenance functions. Both handlers validate x-cron-secret themselves.
create or replace function public.invoke_edge_cron(p_slug text, p_auth_mode text default 'cron_secret')
returns bigint
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $function$
declare
  v_project_url text;
  v_cron_secret text;
  v_request_id bigint;
begin
  if p_slug not in (
    'deliver-notifications',
    'expire-and-advance-delivery-offers',
    'expire-sourcing-offers',
    'release-expired-inspections',
    'reconcile-ledger',
    'check-failed-sign-ins'
  ) then
    raise exception 'Edge function is not on the scheduled-job allowlist.';
  end if;
  if p_auth_mode <> 'cron_secret' then
    raise exception 'Only Vault-backed cron-secret authentication is permitted.';
  end if;

  select decrypted_secret into v_project_url
  from vault.decrypted_secrets where name = 'project_url' limit 1;
  select decrypted_secret into v_cron_secret
  from vault.decrypted_secrets where name = 'CRON_SECRET' limit 1;
  if v_project_url is null or length(trim(v_project_url)) = 0
     or v_cron_secret is null or length(trim(v_cron_secret)) < 64 then
    raise exception 'Scheduled Edge Function Vault configuration is incomplete.';
  end if;

  select net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/' || p_slug,
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',v_cron_secret),
    body := jsonb_build_object('source','pg_cron'),
    timeout_milliseconds := 60000
  ) into v_request_id;
  return v_request_id;
end
$function$;

-- Re-schedule by stable job name; pg_cron updates existing jobs in place.
select cron.schedule(
  'edge-reconcile-ledger',
  '15 2 * * *',
  $cmd$select public.invoke_edge_cron('reconcile-ledger','cron_secret');$cmd$
);
select cron.schedule(
  'edge-check-failed-sign-ins',
  '*/5 * * * *',
  $cmd$select public.invoke_edge_cron('check-failed-sign-ins','cron_secret');$cmd$
);

revoke all on function public.invoke_edge_cron(text,text) from public, anon, authenticated;
grant execute on function public.invoke_edge_cron(text,text) to postgres, service_role;
