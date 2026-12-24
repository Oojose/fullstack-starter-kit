-- All scheduled Edge workers authenticate with the existing Vault-backed CRON_SECRET.
-- No service-role credential is stored in Vault or sent by pg_cron.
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
  if p_slug not in ('deliver-notifications','expire-and-advance-delivery-offers','expire-sourcing-offers','release-expired-inspections') then
    raise exception 'Edge function is not on the scheduled-job allowlist.';
  end if;
  if p_auth_mode <> 'cron_secret' then
    raise exception 'Only Vault-backed cron-secret authentication is permitted.';
  end if;
  select decrypted_secret into v_project_url from vault.decrypted_secrets where name = 'project_url' limit 1;
  select decrypted_secret into v_cron_secret from vault.decrypted_secrets where name = 'CRON_SECRET' limit 1;
  if v_project_url is null or length(trim(v_project_url)) = 0 or v_cron_secret is null or length(trim(v_cron_secret)) < 64 then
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

do $$
begin
  -- Update existing registrations by their target slug to avoid duplicate schedules.
  update cron.job set command = $cmd$select public.invoke_edge_cron('deliver-notifications','cron_secret');$cmd$
    where command like '%deliver-notifications%';
  if not found then perform cron.schedule('edge-deliver-notifications','* * * * *',$cmd$select public.invoke_edge_cron('deliver-notifications','cron_secret');$cmd$); end if;

  update cron.job set command = $cmd$select public.invoke_edge_cron('expire-and-advance-delivery-offers','cron_secret');$cmd$
    where command like '%expire-and-advance-delivery-offers%';
  if not found then perform cron.schedule('edge-expire-delivery-offers','* * * * *',$cmd$select public.invoke_edge_cron('expire-and-advance-delivery-offers','cron_secret');$cmd$); end if;

  update cron.job set command = $cmd$select public.invoke_edge_cron('expire-sourcing-offers','cron_secret');$cmd$
    where command like '%expire-sourcing-offers%';
  if not found then perform cron.schedule('edge-expire-sourcing-offers','* * * * *',$cmd$select public.invoke_edge_cron('expire-sourcing-offers','cron_secret');$cmd$); end if;

  update cron.job set command = $cmd$select public.invoke_edge_cron('release-expired-inspections','cron_secret');$cmd$
    where command like '%release-expired-inspections%';
  if not found then perform cron.schedule('edge-release-expired-inspections','* * * * *',$cmd$select public.invoke_edge_cron('release-expired-inspections','cron_secret');$cmd$); end if;
end $$;

revoke all on function public.invoke_edge_cron(text,text) from public, anon, authenticated;
grant execute on function public.invoke_edge_cron(text,text) to postgres, service_role;
