-- The edge cron invoker reads CRON_SECRET from Vault and sends it as x-cron-secret.
-- Generate it once here without returning the plaintext to the migration caller.
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'CRON_SECRET') then
    perform vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'CRON_SECRET', 'Authenticates scheduled TES Edge Function invocations');
  end if;
end
$$;

create or replace function public.verify_cron_secret(p_secret text)
returns boolean
language sql
security definer
set search_path = public, vault
as $$
  select coalesce(
    p_secret is not null
    and length(p_secret) >= 64
    and exists (
      select 1 from vault.decrypted_secrets
      where name = 'CRON_SECRET' and decrypted_secret = p_secret
    ),
    false
  );
$$;

revoke all on function public.verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_cron_secret(text) to service_role;
