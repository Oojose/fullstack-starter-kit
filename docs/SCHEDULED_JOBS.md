# Scheduled jobs

The linked Supabase project is on the Free plan. `pg_cron` and `pg_net` are available in this project, so database maintenance and guarded Edge Function schedules are registered in Supabase.

## Active database jobs

| Job | Schedule (UTC) | Purpose |
|---|---:|---|
| `sweep-broadcasts` | Every minute | Advance and clean up order broadcasts |
| `expire-dispute-proposals` | Every 5 minutes | Expire proposals whose response deadline passed |
| `verification-expiry-reminders` | Daily at 02:15 | Expire/remind on verification records |

## Guarded Edge Function jobs

These jobs are registered, but intentionally make no HTTP request until their required Vault secrets exist.

| Job | Schedule (UTC) | Authentication |
|---|---:|---|
| `edge-deliver-notifications` | Every minute | Service-role bearer token |
| `edge-expire-delivery-offers` | Every minute | Service-role bearer token |
| `edge-expire-sourcing-offers` | Every minute | Service-role bearer token |
| `edge-release-expired-inspections` | Every 5 minutes | `x-cron-secret` |

The `public.invoke_edge_cron` wrapper uses an explicit function allowlist and returns without making a request when credentials are missing. The project URL is already stored in Vault as `project_url`.

## Owner setup required

Do not paste secrets into GitHub, source files, or ChatGPT.

1. In Supabase Dashboard → Project Settings → Edge Functions → Secrets, set `CRON_SECRET` to a strong random value.
2. In the Supabase SQL Editor, store the same value in Vault:

```sql
select vault.create_secret(
  '<same value configured as the Edge Function CRON_SECRET>',
  'CRON_SECRET',
  'Shared secret for pg_cron Edge Function calls'
);
```

3. Store the project's service-role key in Vault. Use the secret key from Project Settings → API; do not expose it in client code:

```sql
select vault.create_secret(
  '<service-role secret key>',
  'service_role_key',
  'Bearer credential for pg_cron service-role Edge Function calls'
);
```

Once those entries exist, the guarded schedules begin invoking their functions automatically. The Edge Functions still perform their own authentication checks.

## Intentionally not scheduled yet

- `reconcile-deposits`, `reconcile-withdrawals`, and `reconcile-ledger`: their current source comments explicitly say they are not to be run against a live account. They need a separate live-readiness review before activation.
- `check-failed-sign-ins`: requires the failed-sign-in Auth Hook migration and Auth Hook configuration. It is not activated until that dependency is installed and verified.

Do not remove the no-secret guard or call these jobs directly from an unauthenticated client.
