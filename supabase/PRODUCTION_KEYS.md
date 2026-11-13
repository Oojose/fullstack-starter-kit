# Everything TES needs to run in live production

Built from what the code reads (`Deno.env.get(...)` in `supabase/functions`, `import.meta.env` in `src`). Anything not listed here is not used.
**Where to put them:** server secrets → Supabase dashboard → *Edge Functions → Secrets* (never in GitHub, never in `VITE_*`). Browser values → Lovable / hosting environment variables (these are public by design).

## A. Already provided — don't add
| Name | What |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Injected into Edge Functions by Supabase; server-only, never copy into the browser or GitHub |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` | The URL and publishable key are already in `.env` (browser-safe; the publishable key is public by design) |

## B. Required to launch (app works, money does not move yet)
| Name | Where | Why / how to get it |
|---|---|---|
| **Custom SMTP** (host, port, user, password, sender) | Supabase → Auth → SMTP | Supabase's built-in mailer is limited to a handful of emails per hour: sign-up confirmation and password reset will stall. Use Resend, Postmark, SendGrid or AWS SES with your own domain (set SPF/DKIM) |
| Auth **Site URL** + **Redirect URLs** | Supabase → Auth → URL Configuration | Your production domain, and add `https://<domain>/reset-password` and `https://<domain>/` |
| `CRON_SECRET` | secret | Any long random string; protects the scheduled jobs |

## C. Required for real money (Paystack, NGN)
| Name | Value | Notes |
|---|---|---|
| `PAYMENT_PROVIDER` | `paystack` | |
| `PAYSTACK_SECRET_KEY` | `sk_test_…` then `sk_live_…` | Paystack dashboard → Settings → API Keys. Use test first |
| `PAYSTACK_BASE_URL` | `https://api.paystack.co` | optional (default) |
| `PAYOUT_PROVIDER` / `PAYOUTS_ENABLED` | `paystack` / `true` | withdrawals stay off until both are set |
| `PAYSTACK_DVA_VALIDATION` | omit | Customer validation (BVN + bank account) stays **required**. `optional` only with Paystack's written confirmation |
| `PAYSTACK_DVA_PREFERRED_BANK` | optional | defaults: `test-bank` (test key), `wema-bank` (live) |
| `DVA_REQUIRE_IDENTITY` | omit | identity verification is required before an account number is issued |
| `CARD_TOPUPS_ENABLED` | omit | card checkout stays off |
| `TOPUP_MIN_MINOR`, `TOPUP_MAX_MINOR` | optional | only used if card top-ups are enabled |

Paystack **account** requirements (not keys): business approved for wallets/escrow/payouts; Transfers enabled with enough balance; transfer **OTP turned off** (or payouts will wait for approval); webhook URL set for test **and** live; **IP whitelisting off** if you enabled it (Supabase Edge Functions have no fixed outbound IP).

## D. Identity verification (needed before anyone can withdraw)
| Name | Notes |
|---|---|
| `VERIFICATION_WEBHOOK_SECRET` | signs callbacks to `verification-callback` |
| **A KYC/KYB vendor account** | **No vendor is integrated in this codebase.** Until one is, staff verify users by hand in the back office (Verification), and nobody can withdraw until they are verified. For Nigeria, vendors such as Smile ID, Dojah or Prembly offer BVN/NIN/CAC checks; an adapter must be written to call them and post to `verification-callback` |

## E. Features you can leave off at launch
| Feature | Names | Notes |
|---|---|---|
| Maps / address search | `GOOGLE_MAPS_API_KEY` | Google Cloud → Geocoding API; restrict the key to the API and set a quota |
| Video/voice calls | `DAILY_API_KEY`, `DAILY_DOMAIN`, `DAILY_BASE_URL` | Daily.co |
| WhatsApp | `ENABLE_WHATSAPP=true`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_NUMBER`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE`; browser: `VITE_ENABLE_WHATSAPP=true` | Meta WhatsApp Business Cloud API; webhook → `…/functions/v1/ingest-whatsapp-webhook` |
| Telegram | `ENABLE_TELEGRAM=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`; browser: `VITE_ENABLE_TELEGRAM=true` | BotFather; webhook → `…/functions/v1/ingest-telegram-webhook` with the secret token |
| Receipt email | `RESEND_API_KEY` (or `BREVO_API_KEY`), `EMAIL_FROM` (an address on a domain verified with the provider), optional `EMAIL_FROM_NAME`, `PUBLIC_APP_URL` | Resend or Brevo free tier. Without it receipts are still issued and shown under Wallet → Receipts; they are simply not emailed. Retries run from `deliver-notifications` |
| TON | `VITE_ENABLE_TON` | leave unset |

## F. Not keys, but production will not work without them
* The new migration `20261028130000_paystack_virtual_accounts.sql` applied (see DEPLOY_AND_UNBLOCK.md).
* Extensions `pg_cron` and `pg_net` enabled (Database → Extensions) for the schedules.
* A platform-admin identity: the project owner must provision the trusted `platform_admin` assignment in `public.user_roles` (there is deliberately no public sign-up path). Do not use `profiles.is_platform_admin` or user-editable metadata as an authorization grant. The back office requires a current AAL2/TOTP session; see `docs/ADMIN_ACCESS.md`.
* A domain with HTTPS, and a monitoring owner for `select payment_ops_overview();`.

## G. Sign-in providers (Supabase dashboard, not env vars)
- **Phone sign-up/sign-in:** Authentication → Providers → Phone: enable and add Twilio (Account SID, Auth Token, Messaging Service SID). Without it the phone option fails with a clear message.
- **Auth emails** (confirm, reset): Authentication → SMTP: use the same Resend or Brevo sender domain as receipts.

## H. Push, SMS and email alerts
| Feature | Where | Value |
|---|---|---|
| Web push | Edge secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:you@yourdomain`); browser build: `VITE_VAPID_PUBLIC_KEY` (the same public key) | Generate once with `npx web-push generate-vapid-keys`. Never change them later: every subscribed device would stop receiving alerts. |
| SMS alerts | Edge secrets: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_MESSAGING_SERVICE_SID` (preferred) or `TWILIO_FROM` | Nigerian networks need a registered sender ID; set it up in Twilio before turning SMS on. Each SMS costs money, so it is off by default per person. |
| Email alerts | Same as receipt email (section E) | `RESEND_API_KEY` or `BREVO_API_KEY`, `EMAIL_FROM`, `PUBLIC_APP_URL` |
Without a provider the delivery fails with a plain reason in `notification_deliveries.last_error`; nothing pretends to send.


## I. Security controls (all optional settings; the defaults are the safe ones)
| Setting | Default | What it does |
|---|---|---|
| `MFA_ADMIN_POLICY` | `always` | Admins must have passed two-step sign-in this session before deciding disputes. `off` switches it off (not recommended). |
| `MFA_WITHDRAWAL_POLICY` | `enrolled` | Anyone who has set up two-step sign-in must use it to withdraw. `all` makes it compulsory for everyone; `off` disables. |
| `WITHDRAWAL_COOLING_OFF_HOURS` | `24` | Wait after a payout account is added or changed before money can go to it. |
| `WITHDRAWAL_DAILY_LIMIT_MINOR` | `500000000` (₦5,000,000) | Most a person can withdraw in a rolling 24 hours, in kobo. |
| `ALERT_WEBHOOK_URL` | unset | Slack or Discord incoming-webhook URL. Without it events are still recorded in `security_events`, just not pushed to a channel. |
| `ALERT_LARGE_WITHDRAWAL_MINOR` | `200000000` (₦2,000,000) | A single withdrawal at or above this raises an alert. |
| `ALERT_PAYOUT_HOURLY_MINOR` | `5000000000` (₦50,000,000) | Total withdrawals across the platform in one hour at or above this raises a critical alert. |

Supabase dashboard: Authentication → Multi-Factor → make sure TOTP is enabled. Turn on CAPTCHA and keep the built-in sign-in rate limits on.
**Failed sign-ins:** TES now records wrong passwords for real accounts and alerts on a burst (5 in 10 minutes on one account). To switch it on: apply `20261106140000_failed_sign_in_alerts.sql`, deploy `check-failed-sign-ins`, schedule it (line in `DEPLOY_AND_UNBLOCK.md`), and in the Supabase dashboard go to Authentication → Hooks → Password verification attempt → choose the Postgres function `hook_password_verification_attempt` (a paid-plan Auth feature; without it nothing is recorded). Attempts for an email with no account are not recorded; keep Auth's rate limits and CAPTCHA on for those.
**Admin actions in the database:** `20261106130000_admin_actions_need_second_step.sql` makes every admin and staff policy and function require a session that passed two-step sign-in. An administrator must therefore have set it up (Settings → Security) before the back office works. Emergency switch for the owner only: `alter database postgres set app.admin_mfa = 'off';` (undo with `reset app.admin_mfa`).
**Error tracking (Sentry or similar):** needs the SDK installed (`@sentry/react` for the app, the Deno SDK for functions) and a DSN, which I could not do without registry access. Add it where `src/lib/error-capture.ts` records errors and in `errorResponse` in `supabase/functions/_shared/client.ts`; do not send request bodies or tokens.
**Cross-user access test:** create two ordinary test accounts on a branch and run `RLS_TEST_URL=… RLS_TEST_ANON_KEY=… RLS_USER_A_EMAIL=… RLS_USER_A_PASSWORD=… RLS_USER_B_EMAIL=… RLS_USER_B_PASSWORD=… npx vitest run src/test/rls.integration.test.ts`. It is skipped when these are not set.
