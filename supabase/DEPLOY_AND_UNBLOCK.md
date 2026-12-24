# Production deployment and operations

This document records the current release controls and operational boundaries. It must be updated when the deployment model changes.

## Current deployment boundaries

- **Supabase project:** the connected production project is `lsiijedcrbutnelurynw`.
- **Preview isolation:** a separate preview Supabase project has not yet been provisioned. Vercel preview builds must not be pointed at production credentials. Until preview isolation is provisioned, use the isolated local Supabase database in CI for migration validation.
- **Frontend:** Vercel previews build from pull requests; production is promoted from merged `main`.
- **Database migrations:** the approved production Edge release workflow previews pending migrations, applies them, pins `ESCROWPAY_ENV=test`, deploys source-controlled Edge Functions with `--prune`, and verifies deployed function source against the exact approved `main` commit.
- **Production approval:** the release workflow targets the `production` GitHub environment and rejects stale SHAs. Required reviewers for that environment and main-branch protection are not confirmed by the connected GitHub integration; a repository admin must configure and verify required reviewers, PR-only merges, and required status checks before live promotion. The currently returned repository ruleset list is empty.
- **Payments:** EscrowPay remains test-only. Live keys and live collection are not enabled. The current Merchant API OpenAPI contract advertises only `bank_transfer`; do not expose card or mobile-money checkout until EscrowPay documents and enables those channels.
- **Provider settlement:** funds remain provider-held; release follows buyer receipt confirmation or the explicitly agreed inspection policy. Compliance holds, disputes, unknown provider outcomes and incomplete payee sets must fail closed.
- **No test transactions are seeded or created by CI.** A real end-to-end sandbox order/payment lifecycle remains an explicit acceptance gate.

## Scheduled operations

All scheduled Edge invocations use the Vault-backed `project_url` and `CRON_SECRET`; no service-role key is embedded in cron commands or migration SQL. Each Edge handler validates the secret itself.

| Job | Schedule | Purpose |
|---|---:|---|
| `deliver-notifications` | Every minute | Deliver queued notifications and receipts |
| `expire-and-advance-delivery-offers` | Every minute | Advance expired delivery offers |
| `expire-sourcing-offers` | Every minute | Expire stale sourcing offers |
| `release-expired-inspections` | Every 5 minutes | Process eligible inspection releases and retryable provider operations |
| `reconcile-ledger` | Daily at 02:15 UTC | Record ledger integrity checks; never moves money |
| `check-failed-sign-ins` | Every 5 minutes | Detect and report failed-sign-in bursts |
| `expire-dispute-proposals` | Every 5 minutes | Expire stale dispute proposals |
| `verification-expiry-reminders` | Daily at 02:15 UTC | Send verification expiry reminders |
| `sweep-broadcasts` | Every minute | Resume queued broadcasts |

The schedule migration is `20261224140000_schedule_ledger_and_signin_checks.sql`. Confirm the actual job history and HTTP response status in `cron.job_run_details` and `net._http_response`; a successful cron enqueue alone does not prove an Edge handler returned HTTP 200.

## Release procedure

1. Merge a focused PR only after required CI checks pass and its Vercel preview is READY.
2. Confirm the merged commit is the current `main` SHA.
3. Dispatch `.github/workflows/deploy-escrowpay.yml` from `main` with that exact SHA.
4. Approve the protected `production` environment.
5. Review the migration dry-run output before migrations are applied.
6. Confirm the workflow deploys and prunes Edge Functions, probes gateway-exempt endpoints without a bearer token, and passes exact source-parity verification.
7. Verify the production deployment and scheduled Edge responses after release.

Never deploy Edge Function changes by ad-hoc manual upload. Do not skip source-parity checks or use `--prune` outside the approved release workflow.

## Security and account controls

- Admin and staff routes remain capability-scoped and require the platform MFA/AAL2 gate.
- The account holder must complete authenticator enrollment interactively; a service account or SQL update cannot enroll an authenticator on the user's behalf.
- Keep RLS, server-only table access, function grants, and security-definer search paths restrictive. The server-only tables with RLS enabled and no client policy are intentionally inaccessible to clients unless a reviewed feature requires a policy.
- Do not store service-role keys, EscrowPay keys, webhook secrets, or cron secrets in source control or frontend variables.
- Cross-user RLS tests must run against isolated users and data; production customer data must never be used for those tests.

## Outstanding launch gates

- Provision a separate preview Supabase project and configure preview-only credentials before using authenticated preview flows.
- Complete the provider sandbox acceptance run: create order, create checkout, simulate/fund, reconcile all expected payees, fulfill, confirm receipt, release; then test refund, dispute, duplicate/delayed webhook, compliance hold, unknown outcome, and retry.
- Confirm card and mobile money only after the EscrowPay Merchant API contract supports them.
- Complete the account holder's admin authenticator enrollment.
- Verify Daily.co with real project keys before enabling calling in production.
- Remove `unsafe-inline` from the script policy only after nonce coverage is verified across the application.
