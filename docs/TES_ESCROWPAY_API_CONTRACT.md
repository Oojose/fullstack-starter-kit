# EscrowPay API contract notes (supplied Merchant API v0.1.0)

This document records only the integration-relevant contract details visible in the supplied 13 December 2026 OpenAPI export. It is not evidence that live credentials, KYB, or production processing are enabled.

## Environment and credentials
- Merchant API base: `https://production-business-api.escrowpay.app/api/v1`.
- Test and live use the same host; the API key selects the book. Call `GET /credential-context` before any workflow and reject live credentials until the formal launch gate is approved.
- API keys are server-side only in `X-API-Key`. Webhook endpoint registration is done in the EscrowPay dashboard and is not part of the public OpenAPI surface.

## Parties
- `POST /parties/onboard` creates a new person or CAC-registered business party after verification; it requires an `Idempotency-Key`.
- Individual onboarding uses `type: nin|bvn`, `identifier`, and a matching `date_of_birth` in YYYY-MM-DD form. Business onboarding uses `type: business_registration`, RC number as `identifier`, `company_type: rc|bn|it|lp|llp`, and the exact CAC registry email.
- Store the provider party id and verification result only. Do not persist raw NIN/BVN/CAC identifiers or identity documents. A missing provider photo is normal.
- Returning users are looked up with `GET /parties?external_reference=...`.

## Transactions and checkout
- `POST /transactions` creates a draft and requires `Idempotency-Key`, `amount_minor`, payer party and beneficiary party (or supported split beneficiaries).
- Set `release_policy: manual_only` and `refund_policy: manual_only` explicitly. Do not configure automatic release/refund for TES marketplace transactions.
- The documented default `payout_preference` is `retain_in_wallet`; never omit it. The allowed values are `inherit_business_default|retain_in_wallet|automatic|manual`. The exact operational meaning of `manual` and the provider's bank payout mechanics must be confirmed against the merchant agreement/sandbox before selecting a live setting.
- `POST /transactions/{id}/activate` requires a version and `Idempotency-Key`.
- `POST /transactions/{id}/checkout-sessions` requires `Idempotency-Key`. An empty body defaults to bank transfer. The only documented channel is `bank_transfer`; session amount/milestone options are restricted to `partial_allowed` transactions.
- Read current state from `GET /transactions/{id}`; never infer funding from a browser redirect or webhook alone.

## Release and refund
- `POST /transactions/{id}/releases` requires `amount_minor` and `Idempotency-Key`; `beneficiary_party_id` is required for multi-seller deals.
- `POST /transactions/{id}/refunds` requires `amount_minor`, `source: escrow_held|wallet_available|reserve`, and `Idempotency-Key`. The source and available amount must be checked against the provider's live transaction/ledger state. TES policy remains: refund only the original payer, only from funds confirmed as still held, and never after release.
- A provider compliance/administrative hold or TES dispute must block release/refund requests until the provider's current state and authorized outcome are confirmed.
- Every financial write uses a stable idempotency key and is reconciled after ambiguous responses.

## Funding events and webhook verification
- Webhook signatures use `EscrowPay-Signature: t=<unix_seconds>,v1=<hex_hmac>`.
- Verify HMAC-SHA256 over ASCII timestamp, one dot byte, and the exact raw request-body bytes. Reject timestamps more than 300 seconds from current time and compare signatures in constant time.
- Accept current and previous secrets only during the documented 24-hour rotation overlap.
- Deduplicate using `EscrowPay-Event-Id` / body `id`; the body id is authoritative because the header is not signed.
- Webhook delivery is at-least-once. Treat the inbox as notification only. For payment events, fetch `GET /transactions/{transaction_id}` and validate order reference, parties, amount, currency and current status before any state transition.
- `transaction.funded` and `transaction.partially_funded` expose `funded_minor`, `funding_fee_deducted_minor`, `amount_minor`, and `status`. Use status to distinguish fully funded from partial; do not compare funded amount to deal amount when the business pays the fee.
- Underpayment remains partially funded and is not automatically refunded. Overpayment may be refundable only when provider disposition says so; small excess can be credited to the merchant wallet and must not be promised back to the payer.
- Payout completion may occur per beneficiary on split releases.

## Explicitly unverified before live launch
- Signed API Services Agreement, legal role/custody/safeguarding, fee allocation, liability, data-processing and dispute terms.
- Exact live response payloads (the export labels several 200/201 response schemas underspecified).
- Sandbox proof for the payout preference and bank payout destination mechanics.
- KYB approval, test credential context, webhook registration and complete sandbox scenarios.

## Sandbox integration implementation status (13 Dec 2026)

- Added server-only `escrowpay-marketplace` Edge Function. It rejects live-key prefixes and verifies `GET /credential-context` reports `environment: test` before each provider API operation.
- Added buyer/seller participant onboarding UI, seller payout-account registration, bank picker, and buyer hosted-checkout action in the marketplace order page.
- The function supports participant onboarding, bank listing, payout-account create + verify + read, transaction create + activate + hosted checkout, and provider transaction reconciliation.
- Raw NIN/BVN/CAC identifiers, dates of birth and full account numbers are sent to EscrowPay for the request only. TES persists provider party IDs, verification outcomes, provider payout-account IDs, masked last four digits and safe status metadata only.
- Added server-only participant and payout-account mapping tables. RLS is enabled and direct anon/authenticated access is revoked. Supabase-generated TypeScript database types were refreshed.
- New order funding no longer uses the old internal-ledger `deposit-funds` / `confirm-deposit` path. Paystack provider calls are hard-disabled in the shared provider client; legacy wallet UI is read-only and historical ledger tables are retained.
- Internal TES ledger settlement is blocked for provider-held escrow payments. The legacy inspection scheduler skips provider-held orders; dispute resolution cannot settle an EscrowPay order through the TES wallet ledger.
- **Release/refund execution remains deliberately locked.** EscrowPay's API export does not establish whether `payout_preference: manual` pays the verified bank account or retains funds in the business wallet. The current default when omitted is `retain_in_wallet`. Do not enable release or refunds until a sandbox test proves the destination and lifecycle, and confirms original-payer refund behavior. No automatic release/refund has been activated.
- The sandbox function is deployed with JWT verification enabled. No live credential is accepted, and no live transaction has been created.

### Remaining validation before enabling release/refund

1. Confirm the configured Supabase secret name is one of `ESCROWPAY_API_KEY` or `ESCROWPAY_SECRET_KEY`, and that its key prefix is `ep_test_sk_`. Never expose the value in the client.
2. Run the test-key identity fixtures for buyer and seller, including failed and under-review cases.
3. Create and verify a sandbox seller payout account; inspect the returned eligibility and masked destination.
4. Create, activate and fund a sandbox transaction; reconcile it using `GET /transactions/{id}`, including partial funding, overpayment and administrative hold cases.
5. In a sandbox-only transaction, prove release payout destination and refund source/recipient behavior. Only then implement scheduled automatic release after inspection expiry and approved refunds after cancellation/dispute resolution.
6. Keep the legacy ledger and wallet tables as immutable audit history. Drop them only after legal/accounting review and verified zero balances, reservations, pending deposits and withdrawals across the complete historical period.

## Provider-money movement safety gates

- The marketplace function now refuses all release operations unless `ESCROWPAY_RELEASE_DESTINATION_VERIFIED=true` is explicitly set after a sandbox release confirms the verified seller bank destination. It refuses refund operations unless `ESCROWPAY_REFUND_SANDBOX_VERIFIED=true` is explicitly set after a sandbox refund confirms original-payer return from `escrow_held`.
- Both flags are intentionally absent/false until provider behaviour is observed and documented. Do not set either flag based only on the OpenAPI export.
- Paystack seller subaccount creation now returns HTTP 410. Existing Paystack DVA, top-up, deposit, withdrawal, payout and reconciliation endpoints are retired at the deployed Edge Function layer; Paystack webhooks are acknowledged and ignored.
- `confirm-delivery` no longer tells users that release will automatically happen before the provider payout route has been validated.
- A real sandbox end-to-end transaction still requires an authenticated TES buyer and seller, successful EscrowPay test identity fixtures, a verified sandbox seller bank account and a funded sandbox checkout. The current production database had no marketplace orders/payments at the last check, so there was no existing order suitable for a safe test run.

## Live mode gate

- The current server client rejects live key prefixes and requires the provider credential context to say `test`. Do not remove this guard or create a live transaction until KYB approval, settlement/custody role, contract, fee, dispute and data-processing obligations are confirmed and the exact buyer, seller, order and amount are approved.

## Deployed migration verification (13 Dec 2026)

Supabase deployment check:
- `escrowpay-marketplace` v4 (JWT required), `escrowpay-webhook` v3 (HMAC-only), `confirm-delivery` v15 (JWT required), `resolve-dispute` v15 (JWT required), `release-expired-inspections` v14 (cron secret required), and `reconcile-ledger` v8 (cron secret required) are active.
- Legacy Paystack top-up, DVA, deposit, withdrawal, bank picker, seller-subaccount and transporter payout endpoints are deployed as fail-closed 410 handlers. The old Paystack payment/payout webhooks acknowledge and ignore events. The legacy Paystack ledger balance check is disabled at the provider layer while preserving the daily internal ledger integrity snapshot.
- Latest database verification: zero marketplace orders/payments, zero wallet balances/deposits/reservations/withdrawal requests/ledger rows, zero EscrowPay participant/payout-account/operation/webhook/refund rows; one profile/auth user and no seller profiles.
- No sandbox E2E transaction could be created because there is no test seller, order, EscrowPay party or verified sandbox payout account in the project. This must be performed with two test users and EscrowPay's documented sandbox identity fixtures; no real NIN/BVN or live customer funds should be used for the test.
- No live credential is accepted by the deployed marketplace function. No live transaction has been created. The release and refund feature flags remain off until provider outcomes have been observed and evidenced in the sandbox.

### Automatic reconciliation schedule

- The existing `edge-release-expired-inspections` pg_cron job is active every five minutes and invokes the deployed `release-expired-inspections` Edge Function through the Vault-backed `invoke_edge_cron` helper. The latest inspected cron executions succeeded.
- The job now reconciles webhook inbox events and pending provider-operation journals using fresh EscrowPay transaction reads. It will not release or refund while the explicit sandbox-verification and automatic-operation flags are unset.
- The function validates the cron secret against the Vault-backed `verify_cron_secret` RPC. It does not log or return the secret itself.

### Payout account name-match rule

- A seller payout account is not treated as checkout-eligible merely because the provider returns a generic verified/eligible status. TES records the provider's explicit `account_name_match`/`name_match` signal separately and requires it to be true before allowing checkout. The OpenAPI response schema is underspecified, so a missing name-match field leaves the payout account pending rather than assuming a match.
