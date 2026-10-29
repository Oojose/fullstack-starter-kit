# Everything TES needs to run in live production

Built from what the code reads (`Deno.env.get(...)` in `supabase/functions`, `import.meta.env` in `src`). Anything not listed here is not used.
**Where to put them:** server secrets → Supabase dashboard → *Edge Functions → Secrets* (never in GitHub, never in `VITE_*`). Browser values → Lovable / hosting environment variables (these are public by design).

## A. Already provided — don't add
| Name | What |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Injected into every Edge Function by Supabase |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` | Already in `.env` (browser-safe) |

## B. Required to launch (app works, money does not move yet)
| Name | Where | Why / how to get it |
|---|---|---|
| `VITE_APP_MODE=production` | browser env | Without it the app runs on the in-browser demo store, not Supabase |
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
| TON | `VITE_ENABLE_TON` | leave unset |

## F. Not keys, but production will not work without them
* The new migration `20261028130000_paystack_virtual_accounts.sql` applied (see DEPLOY_AND_UNBLOCK.md).
* Extensions `pg_cron` and `pg_net` enabled (Database → Extensions) for the schedules.
* An admin account: set `profiles.is_platform_admin = true` for your own user in the SQL editor (one-time; there is deliberately no sign-up path to it).
* A domain with HTTPS, and a monitoring owner for `select payment_ops_overview();`.
