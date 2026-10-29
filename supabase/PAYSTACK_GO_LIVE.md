# Paystack: NGN bank-transfer deposits and bank withdrawals — setup, tests and release gates

Nothing here has been run against a Paystack account (test or live). The code follows Paystack's published documentation; every claim in "Status" below is tied to evidence.

## 0. Before anything else: confirm the migration state of the real database
`supabase/migrations/` now holds the 52 numbered migrations **and** the two timestamped ones Lovable created. The numbered files sort first. If your live database was built another way (e.g. `reference/ALL_MIGRATIONS.sql`), do **not** run a blind `supabase db push`. Compare first:
```sql
select version from supabase_migrations.schema_migrations order by 1;   -- what Supabase thinks is applied
select to_regclass('public.virtual_accounts'), to_regclass('public.wallet_deposits'), to_regprocedure('public.deposit_record(text,text,uuid,text,bigint,text,boolean,text)');
```
All three objects must exist (migration 0051) before `20261028130000_paystack_virtual_accounts.sql` is applied. That migration is additive and idempotent.

## 1. Secrets (Supabase → Edge Functions → Secrets). Never in `VITE_*`, source or Git.
| Secret | Value |
|---|---|
| `PAYMENT_PROVIDER` | `paystack` |
| `PAYSTACK_SECRET_KEY` | `sk_test_…` first, `sk_live_…` only after the gates below |
| `PAYSTACK_BASE_URL` | `https://api.paystack.co` (optional; this is the default) |
| `PAYOUT_PROVIDER` / `PAYOUTS_ENABLED` | `paystack` / `true` (withdrawals stay off until both are set) |
| `CRON_SECRET` | long random string, used by both reconcile jobs |
| `PAYSTACK_DVA_VALIDATION` | omit (= customer validation **required**). `optional` only if Paystack confirms in writing that your business category is exempt |
| `PAYSTACK_DVA_PREFERRED_BANK` | optional. Default: `test-bank` with a test key, `wema-bank` with a live key (Paystack also documents `titan-paystack`) |
| `DVA_REQUIRE_IDENTITY` | omit (= TES identity verification required before an account number is issued). `false` relaxes it |
| `CARD_TOPUPS_ENABLED` | omit. Card checkout (`initiate-topup`) is refused unless this is `true` |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | already provided by Supabase |

## 2. Deploy
`supabase/config.toml` sets `verify_jwt = false` for `payment-webhook`, `payout-webhook`, `reconcile-withdrawals`, `reconcile-deposits` (they authenticate themselves: HMAC signature / `x-cron-secret`). Creating the files is not deploying them. Run:
```bash
supabase functions deploy create-virtual-account payment-webhook payout-webhook payout-banks request-withdrawal refresh-withdrawal reconcile-withdrawals reconcile-deposits initiate-topup
```
Then confirm in the dashboard (Edge Functions) that each shows a recent deployment and that the four above have JWT verification off.

## 3. Paystack dashboard
Settings → API Keys & Webhooks: set the **test** and **live** webhook URL to
`https://<project-ref>.supabase.co/functions/v1/payment-webhook` (project ref in `supabase/config.toml`).
Paystack registers one URL per mode, so `payment-webhook` handles charge, customer-identification, dedicated-account **and** `transfer.*` events (it hands transfer events to the same verified handler as `payout-webhook`). If you ever give transfers their own URL, point it at `payout-webhook`.
If OTP confirmation of transfers is on (Settings → Preferences) it must be **off** for automatic payouts. If it is on, `request-withdrawal` keeps the funds reserved and the withdrawal shows "processing" — it never reports a payout that has not happened — and it will appear in the stuck-withdrawals alert.

## 4. Switch the product on (admin) and schedule jobs
* Back office → payment methods: enable `virtual_account` / `paystack` / `NGN` for NG. Until then `create-virtual-account` answers "not switched on". Leave `card`, `bank_transfer`, `mobile_money`, `crypto` disabled; the customer UI no longer lists them.
* Schedule (pg_cron + pg_net; adapt `<ref>` and `<CRON_SECRET>`):
```sql
select cron.schedule('reconcile-withdrawals', '*/2 * * * *', $$ select net.http_post('https://<ref>.supabase.co/functions/v1/reconcile-withdrawals', '{}'::jsonb, headers := '{"x-cron-secret":"<CRON_SECRET>","Content-Type":"application/json"}'::jsonb) $$);
select cron.schedule('reconcile-deposits',    '*/10 * * * *', $$ select net.http_post('https://<ref>.supabase.co/functions/v1/reconcile-deposits',    '{}'::jsonb, headers := '{"x-cron-secret":"<CRON_SECRET>","Content-Type":"application/json"}'::jsonb) $$);
```
* Operational view (finance operators): `select payment_ops_overview();` — held deposits, stuck withdrawals, accounts stuck "requested", credited-without-ledger count, webhook outcomes in the last 24h, alert count. Alerts are `audit_log` rows with `action = 'PAYMENT_ALERT'`. **No e-mail/Slack delivery is wired**: someone must watch this view or you must add a notifier.

## 5. How it works
Deposits: customer → `create-virtual-account` (consent, identity gate, name match, BVN + bank account validation at Paystack; BVN/bank details are never stored or logged) → Paystack `customeridentification.*` and `dedicatedaccount.assign.*` events move the request forward only (`requested → active | failed`) → customer transfers from their bank app → `charge.success` (channel `dedicated_nuban`) → signature check → server-to-server `transaction/verify` → the **receiving account number and customer code in Paystack's verified record** must match one active TES account in NGN → `deposit_record()` (idempotent per reference; large/limit-breaching deposits are held for review, not bypassed). `reconcile-deposits` replays anything webhooks missed through the same path.
Withdrawals (existing flow, unchanged order): verification gate → hold funds atomically → bank resolves account name vs legal name → recipient → transfer in kobo with reference `tes_wd_<id>` → `transfer.*` webhook re-verified → complete / release once. Unknown outcomes keep the hold until reconciliation.

## 6. Test matrix (do all with `sk_test_` + `test-bank` before live)
| # | Test | Expected |
|---|---|---|
| 1 | Request an account (identity-verified user) | row `requested`, then `active` with number/bank/name |
| 2 | Request again / click twice / two tabs | same account or "being set up"; one row, one Paystack customer |
| 3 | Validation failure (wrong BVN) | `failed`, reason shown, no account |
| 4 | Transfer via Paystack demo bank app | wallet credited once; `wallet_deposits.credited`; ledger `deposit:paystack:<ref>:c` |
| 5 | Re-send the same webhook (dashboard → resend) | `duplicate_ignored`, balance unchanged |
| 6 | Bad signature (`curl` with wrong header) | 401, nothing written |
| 7 | Amount in body ≠ Paystack's verified amount | `amount_or_currency_mismatch`, no credit, alert |
| 8 | Transfer to an account number TES does not hold | `unknown_virtual_account`, no credit, alert |
| 9 | Amount ≥ `deposit_settings.review_threshold_minor` | `held`, user told "under review", finance releases/rejects |
| 10 | Stop the webhook, transfer, run `reconcile-deposits` | credited exactly once |
| 11 | Withdrawal success / failure / reversal / pending / OTP | completed / released once / released once / stays processing / stays reserved |
| 12 | Two withdrawals racing for one balance | one succeeds, other `insufficient_available` |
| 13 | Sign in as user B and read user A's `virtual_accounts` / `wallet_deposits` | zero rows (RLS) |
| 14 | Confirm Paystack's real `dedicatedaccount.assign.success` payload | the parser reads `data.customer.customer_code`; the handler re-fetches the customer anyway. Record the payload shape here |

## 7. Release gates — do not enable real customer money until all are true
1. Written confirmation from Paystack that your approved business account may: create virtual accounts for marketplace users, collect deposits credited to internal wallets, hold funds during orders/disputes, and pay withdrawals to users' own banks, at your expected volumes.
2. Nigerian financial-services legal advice on CBN licensing/safeguarding for holding customer funds (`reference/docs/COMPLIANCE.md`). A virtual account is a collection account on **your** Paystack business, not a separate custodial account owned by each user.
3. All of section 6 passed on test keys, results recorded.
4. A person owns the daily review of `payment_ops_overview()` and held deposits.

## 8. Withdrawal speed — what is and isn't promised
After the transfer is sent, `request-withdrawal` checks with Paystack for up to ~4 seconds and answers "completed" only if Paystack says so; otherwise the screen shows live progress (it polls `refresh-withdrawal` every 3 s, which asks Paystack). The payout webhook and `reconcile-withdrawals` (every 2 min) finish anything slower. Money reaches the account when the receiving bank credits it: usually seconds, sometimes minutes, and this cannot be guaranteed instant by any wallet. A transfer that needs approval (OTP) stays "processing" with the funds reserved until it is resolved.
