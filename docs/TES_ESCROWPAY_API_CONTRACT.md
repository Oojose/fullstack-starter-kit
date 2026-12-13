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
