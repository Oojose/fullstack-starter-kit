# Production deployment and operations

This guide records the verified state of the connected Supabase project and the steps still required before describing the whole system as production-ready.

## Current deployment snapshot

| Area | Verified state |
|---|---|
| Supabase project | `lsiijedcrbutnelurynw` (`https://lsiijedcrbutnelurynw.supabase.co`) |
| Frontend → Supabase | The browser client reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The committed `.env` contains only the project URL and publishable key; no service-role or provider secret is present. |
| Edge Functions | 63 functions are active. 49 use platform JWT verification. 14 intentionally disable it and validate provider signatures, cron secrets, or service-role callers in their own code. |
| Database extensions | `pg_cron`, `pg_net`, `pgcrypto`, and `supabase_vault` are installed. |
| Cron | Only `sweep-broadcasts` is currently scheduled (every minute). Other scheduled Edge Function jobs are not active yet. |
| Vault | No secrets are currently stored in `vault.decrypted_secrets`. Do not schedule secret-protected Edge Functions until their credentials have been added securely. |
| GitHub CI | The workflow checks secrets, dependencies, TypeScript, changed-file lint, tests, and the production build. It does not deploy the frontend or Edge Functions. |
| PR #6 | Frontend session/persona repairs and role-scoped staff access are awaiting final CI and merge. Changes in that PR are not live until the PR is merged and the relevant app/function deploy is completed. |

## Repository layout

- Frontend: `src/`
- Supabase client: `src/integrations/supabase/client.ts`
- Database migrations: `supabase/migrations/`
- Edge Functions: `supabase/functions/<function-name>/index.ts`
- Shared Edge Function code: `supabase/functions/_shared/`
- Function JWT configuration: `supabase/config.toml`
- Admin access guide: `docs/ADMIN_ACCESS.md`
- Required runtime secrets and provider setup: `supabase/PRODUCTION_KEYS.md`

## Edge Function authentication

The current project has 63 active Edge Functions:

- 49 user-facing functions have `verify_jwt = true`.
- Exactly 14 functions have `verify_jwt = false` because provider webhooks and scheduled/internal jobs cannot present an ordinary user JWT. Their own code must validate the relevant signature or secret.

The intended 14 exceptions are:

`payment-webhook`, `payout-webhook`, `verification-callback`, `ingest-whatsapp-webhook`, `ingest-telegram-webhook`, `reconcile-withdrawals`, `reconcile-deposits`, `release-expired-inspections`, `check-failed-sign-ins`, `reconcile-ledger`, `deliver-notifications`, `expire-sourcing-offers`, `expire-and-advance-delivery-offers`, and `send-notification`.

Do not turn JWT verification off for additional functions just to make a request succeed. Do not turn it on for provider webhooks or cron endpoints unless their handler is deliberately changed to validate the new authentication method.

## GitHub, migrations, and live deployment

A migration file in GitHub is not proof that it ran in production. The repository currently contains 113 SQL migration files, while the connected production database reports 33 recorded migration versions, including older imported history entries. Some older files are legacy snapshots and are not represented by matching version names in the remote history.

**Do not run `supabase db push` across the entire migration directory until the remote migration history and the live schema have been reconciled.** Applying old migrations blindly could duplicate objects or change live business rules. Review the exact migration, confirm the object state, and apply only the approved delta.

The current GitHub Actions workflow is validation-only. It does not publish the Vite frontend or deploy Edge Functions. After PR #6 is approved and merged:

1. Deploy the frontend through the connected Lovable/hosting project that owns the live domain.
2. Deploy only the Edge Functions whose source changed, using the project ref above and the reviewed branch/commit.
3. Confirm each changed function is `ACTIVE`, has the expected source version, and has the intended JWT verification setting.
4. Apply only the migrations that have been reconciled against the production schema.
5. Verify the live routes and backend calls after deployment.

A Supabase preview branch was not created; do not create a paid branch or upgrade the project without explicit approval.

## Scheduled jobs: current blocker

The database has `pg_cron` and `pg_net`, but the only active job is `sweep-broadcasts`. The scheduled Edge Functions are deployed but will not run periodically until jobs are created with their required credentials.

The Supabase Vault is currently empty. Before creating the schedules, the project owner must add the required values in Supabase Dashboard → Database → Vault:

- `project_url`: `https://lsiijedcrbutnelurynw.supabase.co`
- `cron_secret`: the same long random value configured as the Edge Function `CRON_SECRET`
- `service_role_key`: the project's service-role key, only for the existing internal functions that explicitly require a service-role bearer token

Never put those values in GitHub, migration SQL, frontend `VITE_*` variables, or chat. Vault encrypts secrets at rest. Supabase notes that `pg_net` temporarily places request headers in its queue while sending, so keep database access restricted. See the official [Scheduling Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions) and [Vault](https://supabase.com/docs/guides/database/vault) guides.

The existing handlers use these authentication conventions:
- `reconcile-withdrawals`, `reconcile-deposits`, `release-expired-inspections`, `check-failed-sign-ins`, and `reconcile-ledger`: `x-cron-secret`.
- `deliver-notifications`, `expire-sourcing-offers`, `expire-and-advance-delivery-offers`, and `send-notification`: service-role bearer authorization.

Do not create schedules with placeholder secrets. A repeated 401/403 loop is not a production deployment.

## Security posture

- No anonymous-executable `SECURITY DEFINER` functions were found in the latest database check.
- 12 RLS-enabled tables intentionally have no client policies because they are server-only; client grants are revoked. Do not add broad policies to silence the advisor.
- 139 `SECURITY DEFINER` functions remain executable by authenticated users. These are retained where they are application RPCs, RLS helpers, or role-checked operations; do not revoke them in bulk. Continue reviewing them by function body and caller.
- One duplicate unique index is reported on `external_purchase_records`; it is a performance warning, not an authorization issue.
- Leaked-password protection remains unavailable on the current plan. No paid upgrade was made.
- The tracked `.env` contains only browser-safe Supabase URL/publishable-key values. Secret scanning passed on the latest verified commit.

## Back-office access

The back office is at `/admin`. Platform administrators see the full navigation after TOTP/AAL2 verification. Staff are assigned least-privilege roles by a platform administrator and see only their assigned work area. Finance staff receive a separate deposit-review page, not platform-wide finance or commission controls.

See [Admin access and staff roles](../docs/ADMIN_ACCESS.md). Do not authorize staff using client-side metadata or `profiles.is_platform_admin`; privileged database operations check the trusted role assignment and MFA.

## Provider and money-movement settings

Provider integrations, payout settings, commission rates, and fee-waiver rules were not changed in this repair. Do not enable live Paystack transfers, card top-ups, virtual accounts, or payout jobs until the business has completed provider approval, verification, secret setup, and an explicit operational sign-off. See `supabase/PRODUCTION_KEYS.md` and `PAYSTACK_GO_LIVE.md`.

## Operational verification

After deployment, verify in this order:

1. Sign in and confirm the session remains present during profile/role loading failures.
2. Switch among buyer, seller, transporter, and sourcer personas; confirm each shell loads the correct persona.
3. Test buyer open requests, inbox delivery/read receipts, notification settings, profile and avatar fallback, and private receipts.
4. Test staff routes with separate test accounts for each staff role; verify that unassigned routes are redirected and database RPCs reject role mismatches.
5. Test Edge Function health, webhook signature rejection, and cron-secret rejection without sending real payments.
6. Check Supabase Auth, PostgREST, Edge Function, and Postgres logs for errors after deployment.
7. Confirm CI passed for the exact deployed commit and the production build completed.

A successful CI run alone does not prove that hosting deployed the frontend, that cron secrets are configured, or that provider webhooks and scheduled jobs are operational.
