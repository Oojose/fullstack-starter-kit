# Where everything lives, how it gets live, and what can block it

## Where things go
| What | Repo path | Status |
|---|---|---|
| 55 Edge Functions + `_shared` | `supabase/functions/<name>/index.ts` | Restored from `reference/edge-functions` (identical), plus new: `create-virtual-account`, `reconcile-deposits`, `refresh-withdrawal` |
| Migrations | `supabase/migrations/` | 52 numbered (already applied per you) + 2 Lovable files + new `20261028130000_paystack_virtual_accounts.sql` and `20261029090000_security_privacy_hardening.sql` (**neither applied yet — apply both, in this order, before publishing the new frontend**) |
| Function auth settings | `supabase/config.toml` | Updated: see below |
Run `./scripts/restore-supabase-structure.sh` once if `supabase/functions` is empty in your repo.

## How it reaches production (GitHub ↔ Lovable ↔ Supabase)
1. Commit/push these files to the branch Lovable tracks (or import the zip through Lovable and let it commit).
2. **Edge Functions:** Lovable normally deploys functions it finds under `supabase/functions` when it syncs. **Verify in Supabase → Edge Functions** that each function exists and shows a recent deploy time. If one is missing or stale, deploy it:
   `supabase functions deploy <name>` (CLI logged in to project `lsiijedcrbutnelurynw`), or `supabase functions deploy` for all.
3. **Migrations:** a migration file arriving through GitHub is **not guaranteed** to run. Check:
   `select version from supabase_migrations.schema_migrations order by 1;`
   If `20261028130000` is absent, apply it: `supabase db push`, or paste the file into the SQL editor and run it (it is additive and safe to run twice).
4. **Secrets** (PRODUCTION_KEYS.md) — a function that needs a missing secret answers 503 "not available", it does not crash.

## What can block it, and the fix
| Symptom | Cause | Fix |
|---|---|---|
| Webhooks (Paystack, WhatsApp, Telegram, verification) get 401 from Supabase | Platform JWT check is on; providers can't send a JWT | Done in `config.toml` (`verify_jwt = false` for exactly those functions, each verifies its own signature/secret). **The deploy must read `config.toml`**: after deploying, open each function in the dashboard → Details → *Verify JWT* must be OFF for: `payment-webhook`, `payout-webhook`, `verification-callback`, `ingest-whatsapp-webhook`, `ingest-telegram-webhook`, `reconcile-*`, `release-expired-inspections`, `deliver-notifications`, `expire-sourcing-offers`, `expire-and-advance-delivery-offers`, `send-notification`. If not, switch it off there |
| Scheduled jobs return 401/403 | wrong header | `reconcile-*`, `release-expired-inspections` need `x-cron-secret`; `deliver-notifications`, `expire-*`, `send-notification` need `Authorization: Bearer <service role key>` |
| Jobs never run | `pg_cron`/`pg_net` off, or never scheduled | Enable extensions; run the schedule SQL below |
| "Adding money by bank transfer isn't switched on" | `country_payment_methods` rows are seeded **disabled** | Back office → Countries & payments → enable `virtual_account` / Paystack / NGN for NG |
| "Complete identity verification…" for everyone | no KYC vendor integrated; nobody is verified | Verify users by hand in back office → Verification, or integrate a vendor (PRODUCTION_KEYS §D) |
| Sign-up/reset emails don't arrive | default Supabase mailer limits | custom SMTP (PRODUCTION_KEYS §B) |
| Reset link says "expired" at once | `/reset-password` not in Auth redirect URLs | add it |
| Paystack calls fail only in live mode | IP whitelisting, Transfers not enabled, or business not approved | see PAYSTACK_GO_LIVE.md |
| Withdrawal sits at "processing" | transfer OTP on, or bank slow | turn OTP off; `refresh-withdrawal`/reconcile resolve slow banks |

## Schedules (adapt `<ref>`, `<CRON_SECRET>`, `<SERVICE_ROLE_KEY>`)
```sql
-- x-cron-secret jobs
select cron.schedule('reconcile-withdrawals','*/2 * * * *',  $$ select net.http_post('https://<ref>.supabase.co/functions/v1/reconcile-withdrawals','{}'::jsonb, headers := '{"x-cron-secret":"<CRON_SECRET>","Content-Type":"application/json"}'::jsonb) $$);
select cron.schedule('reconcile-deposits',   '*/10 * * * *', $$ select net.http_post('https://<ref>.supabase.co/functions/v1/reconcile-deposits','{}'::jsonb,    headers := '{"x-cron-secret":"<CRON_SECRET>","Content-Type":"application/json"}'::jsonb) $$);
select cron.schedule('release-inspections',  '*/15 * * * *', $$ select net.http_post('https://<ref>.supabase.co/functions/v1/release-expired-inspections','{}'::jsonb, headers := '{"x-cron-secret":"<CRON_SECRET>","Content-Type":"application/json"}'::jsonb) $$);
select cron.schedule('failed-sign-in-alerts','*/5 * * * *', $$ select net.http_post('https://<ref>.supabase.co/functions/v1/check-failed-sign-ins','{}'::jsonb, headers := '{"x-cron-secret":"<CRON_SECRET>","Content-Type":"application/json"}'::jsonb) $$);
select cron.schedule('reconcile-ledger','15 2 * * *', $$ select net.http_post('https://<ref>.supabase.co/functions/v1/reconcile-ledger','{}'::jsonb, headers := '{"x-cron-secret":"<CRON_SECRET>","Content-Type":"application/json"}'::jsonb) $$);
-- service-role bearer jobs
select cron.schedule('expire-delivery-offers','* * * * *',   $$ select net.http_post('https://<ref>.supabase.co/functions/v1/expire-and-advance-delivery-offers','{}'::jsonb, headers := '{"Authorization":"Bearer <SERVICE_ROLE_KEY>","Content-Type":"application/json"}'::jsonb) $$);
select cron.schedule('expire-sourcing-offers','* * * * *',   $$ select net.http_post('https://<ref>.supabase.co/functions/v1/expire-sourcing-offers','{}'::jsonb, headers := '{"Authorization":"Bearer <SERVICE_ROLE_KEY>","Content-Type":"application/json"}'::jsonb) $$);
select cron.schedule('deliver-notifications', '* * * * *',   $$ select net.http_post('https://<ref>.supabase.co/functions/v1/deliver-notifications','{}'::jsonb, headers := '{"Authorization":"Bearer <SERVICE_ROLE_KEY>","Content-Type":"application/json"}'::jsonb) $$);
```
(Putting the service-role key inside a cron command stores it in the database; use Supabase Vault if you prefer.)

## Security fix included
`send-notification` and `expire-and-advance-delivery-offers` had **no caller check** of their own; the platform JWT check accepts the public anon key, so anyone could have used them (for example to push notifications to any user). Both now require the service-role key (`requireServiceRole` in `_shared/client.ts`). Nothing in the app called them from the browser.

## The back office is separate from the app
`/admin` is not in the public JavaScript: every back-office screen is a separate chunk, downloaded only after the server confirms `profiles.is_platform_admin`. Anyone else sees the same "page not found" as any unknown URL; search engines are told not to index `/admin`. Every admin read and write is also re-checked inside the database, so hiding the screens is a second layer, not the only one. For a fully separate site later, serve the same build on an `admin.` subdomain and restrict it at your host (IP allow-list / SSO).

## Order of rollout for the security/privacy changes
1. Apply `20261029090000_security_privacy_hardening.sql` on a Supabase **branch** first; run its checks; then on production.
2. Deploy the Edge Functions (new rate limits, CORS, locked-down internal functions). Set `ALLOWED_ORIGIN` to your domain.
3. Publish the frontend (reads email/phone through `my_contact()`; works both before and after step 1).
4. Run `bun install`, commit `bun.lock`.
5. Watch the console for CSP `[Report Only]` messages, then enforce.
