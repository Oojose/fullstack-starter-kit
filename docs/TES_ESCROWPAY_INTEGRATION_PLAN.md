# TES EscrowPay Integration — implementation and launch gates

## Operating identity
- Contracting legal entity: PERNICUS LTD (CAC-registered; SCUML certificate stated by the company).
- Marketplace/product brand: TES, operated by Pernicus Ltd.
- Intended payment provider: EscrowPay Business API (Nigeria, api.escrowpay.app).
- Bank identified by EscrowPay as holding designated transaction funds: Rubies Microfinance Bank.
- This document does not represent legal advice or a determination that Pernicus has no independent regulatory duties.

## Verified public product behaviour
The EscrowPay Business API website and FAQ currently state:
- Buyer funds are paid by bank transfer into a designated account at Rubies MFB.
- EscrowPay sends transaction webhooks; the marketplace instructs release or refund.
- Release can be split among up to 10 recipients, and partial releases are supported.
- Refunds are only from funds still held and go back to the original paying account; refunded/released funds cannot be recovered through EscrowPay.
- Every buyer and seller must verify before transacting.
- Funds may remain held for up to 90 days; platform must decide release/refund before expiry.
- Tier 1 starts at up to NGN 3,000,000 per transaction.
- Fees published on the API website are charged to the platform: 1.5% on first NGN 250,000, 1.25% on amount above that up to NGN 50m, NGN 150 fixed per funded transaction, payout/refund NGN 40 up to NGN 50,000 and NGN 70 above, NIN/BVN verification NGN 80 once per user, CAC verification NGN 100 once per business. Fees and terms must be confirmed in the signed agreement before live use.

## Important API contract verification blocker
The public marketing page (api.escrowpay.app) currently illustrates `POST /v1/escrows`, `GET /v1/escrows/:id`, `POST /v1/escrows/:id/release`, and `POST /v1/escrows/:id/refund`.
However, the API changelog (api.escrowpay.app/changelogs) documents the current money-moving API as `POST /transactions/{transaction_id}/releases` and `POST /transactions/{transaction_id}/refunds`, with mandatory `Idempotency-Key` on live operations. It also documents 90-day transaction expiry, refunds only to the original funding account, and a `compliance_hold` response.
These public pages are inconsistent about endpoint paths and request/response contracts. The developer documentation at docs.escrowpay.app was not accessible to the integration environment. Therefore **do not guess endpoints, authentication headers, signature algorithms, payload fields, event IDs, or response states**. Before implementing money-moving API calls, obtain the current OpenAPI spec or sandbox examples from Pernicus's EscrowPay dashboard/support and verify against the actual sandbox.

## Target TES state machine
1. Order drafted; buyer and seller accept the exact item/service, price, delivery and transporter terms.
2. Seller and buyer complete EscrowPay-required identity/business verification; seller payout bank name must match verified identity/business record.
3. Server creates one EscrowPay transaction using a stable idempotency key. Save provider transaction ID before showing funding instructions.
4. Buyer pays only by the provider-issued bank transfer details. No TES wallet, manual transfer, Paystack, card, or alternative rail may be described as escrow-protected.
5. Only a signature-verified provider webhook plus provider status verification can mark the transaction funded.
6. Seller dispatches. Buyer inspects and confirms acceptance in TES.
7. TES creates a server-side release operation with immutable amount/recipient snapshot and idempotency key. Release only after buyer acceptance and all dispute/return checks pass.
8. If buyer rejects a material mismatch before acceptance, open TES dispute. Keep funds held. Seller can confirm return or contest. An authorized, evidence-backed dispute outcome can instruct full/partial refund or split release, only while funds remain held and before the 90-day limit.
9. A provider compliance hold is displayed as "Payment under provider review"; never auto-retry money movement until the provider confirms the hold is cleared.
10. Reconcile every provider state transition. Webhooks are at-least-once; deduplicate and make handlers idempotent.

## Buyer/seller/refund rules
- Inspect goods/services before acceptance.
- Buyer may reject a materially non-conforming, missing, short or damaged delivery before acceptance and trigger TES dispute resolution.
- Once buyer accepts and provider release is confirmed, no ordinary change-of-mind refund is promised. Do not waive mandatory statutory consumer rights.
- Never promise refunds after funds have been released: EscrowPay FAQ says it cannot refund paid-out funds.
- Refund goes only to original funding account; do not collect a replacement refund destination.
- TES dispute decisions are platform workflow decisions; only confirmed EscrowPay results represent actual release/refund.
- Optional transporter: seller proposes/selects transporter, buyer explicitly agrees before dispatch; buyer/seller record payer (buyer/seller/shared). Transporter can be a separate beneficiary only if verified and included in provider-approved transaction setup. Do not collect transport money outside the documented payment design.

## Data and security foundation added
Migration `20261210170000_escrowpay_provider_foundation.sql` adds generic provider identifiers, idempotent operation journal and webhook inbox. It is additive and retains all legacy Paystack columns/records for audit. It does not enable payments or move money.

## Required before API code/live enablement
1. Pernicus creates EscrowPay Business account and receives sandbox credentials.
2. Obtain current OpenAPI spec or exact endpoint documentation and sample payloads for create, retrieve, release, partial release, refund, identity/business verification and webhook signature validation.
3. Confirm signed API Services Agreement, fees, liability allocation, bank custody/segregation, dispute responsibilities, data processing, service levels, permitted marketplace activity and the 90-day policy.
4. Confirm Rubies MFB's role and the legal basis for the transaction arrangement. EscrowPay FAQ itself says the provider arrangement does not determine the platform's independent regulatory position.
5. Implement adapter and tests from the actual sandbox contract; test duplicate/reordered webhooks, signature failures, amount mismatch, under-review, release/refund race, partial payout, multiple funding records and provider outage.
6. Review and isolate every legacy order deposit, wallet, ledger, withdrawal, scheduled settlement and dispute-settlement path so marketplace orders cannot accidentally use them.
7. Only after sandbox, security, legal and provider approval: set live secrets in Supabase secrets manager and activate the provider through a controlled server-side feature flag.

## Environment (server-side only)
- `ESCROWPAY_API_BASE_URL` — set from the current provider docs/dashboard, not guessed.
- `ESCROWPAY_SECRET_KEY` — store only as Supabase secret.
- `ESCROWPAY_WEBHOOK_SECRET` — only if the current provider contract issues one and its signature method is documented.
- `TES_ESCROWPAY_ENABLED=false` until all launch gates are satisfied.

Never put secret credentials in the browser, source code, GitHub, support screenshots or chat. Do not paste secrets to ChatGPT.
