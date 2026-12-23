create or replace function public.invoke_edge_cron(p_slug text, p_auth_mode text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_project_url text;
  v_cron_secret text;
  v_service_role_key text;
  v_headers jsonb;
  v_request_id bigint;
begin
  if p_slug not in (
    'deliver-notifications',
    'expire-and-advance-delivery-offers',
    'expire-sourcing-offers',
    'release-expired-inspections'
  ) then
    raise exception 'Edge function is not on the scheduled-job allowlist.';
  end if;

  select decrypted_secret into v_project_url
  from vault.decrypted_secrets where name = 'project_url' limit 1;
  if v_project_url is null or length(trim(v_project_url)) = 0 then return null; end if;

  if p_auth_mode = 'service_role' then
    select decrypted_secret into v_service_role_key
    from vault.decrypted_secrets where name = 'service_role_key' limit 1;
    if v_service_role_key is null or length(trim(v_service_role_key)) = 0 then return null; end if;
    v_headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || v_service_role_key);
  elsif p_auth_mode = 'cron_secret' then
    select decrypted_secret into v_cron_secret
    from vault.decrypted_secrets where name = 'CRON_SECRET' limit 1;
    if v_cron_secret is null or length(trim(v_cron_secret)) = 0 then return null; end if;
    v_headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',v_cron_secret);
    select decrypted_secret into v_service_role_key
    from vault.decrypted_secrets where name = 'service_role_key' limit 1;
    if v_service_role_key is not null and length(trim(v_service_role_key)) > 0 then
      v_headers := v_headers || jsonb_build_object('Authorization','Bearer ' || v_service_role_key);
    end if;
  else
    raise exception 'Unsupported Edge Function authentication mode.';
  end if;

  select net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/' || p_slug,
    headers := v_headers,
    body := jsonb_build_object('source','pg_cron'),
    timeout_milliseconds := 60000
  ) into v_request_id;
  return v_request_id;
end
$function$;

do $$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname='edge-release-expired-inspections' limit 1;
  if v_jobid is not null then perform cron.alter_job(v_jobid, schedule => '* * * * *'); end if;
end $$;
