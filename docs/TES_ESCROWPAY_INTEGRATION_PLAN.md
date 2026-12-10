# TES EscrowPay Integration — implementation and launch gates

## Operating identity
- Contracting entity: PERNICUS LTD; product brand: TES.
- Intended provider: EscrowPay Business API.
- EscrowPay public partner materials identify Rubies Microfinance Bank as the institution holding designated transaction funds. Confirm custody and safeguarding terms in Pernicus's signed API Services Agreement.
- This integration does not determine or remove Pernicus's independent regulatory, AML/KYC, consumer or data-protection obligations.

## Public partner-product facts reviewed 10 December 2026
EscrowPay public partner website and FAQ state:
- Buyer funds arrive by bank transfer into a designated account at Rubies MFB; card funding is not supported for held transactions.
- Provider webhooks report state changes; the platform instructs release or refund.
- A transaction may pay up to 10 recipients; staged/partial releases are supported.
- Refunds are limited to funds still held and return to the original payer's verified bank account. Released funds cannot be recovered through EscrowPay.
- Every buyer and every payee must complete provider-required verification. Individual verification uses NIN or BVN; business verification uses CAC where applicable.
- Funding account instructions are valid for 30 minutes, according to the FAQ.
- Funds may be held for up to 90 days; platform must resolve before expiry.
- Tier 1 is up to NGN 3,000,000 per transaction.
- Published fees: 1.5% on first NGN 250,000, 1.25% on the portion above, plus NGN 150 per transaction; payout/refund NGN 40 up to NGN 50,000 and NGN 70 above; identity check NGN 80 once per user; CAC check NGN 100 once. Confirm fees in the signed agreement.

## Developer documentation status
The supplied URLs were the base docs, checkout-button guide and webhooks guide at docs.escrowpay.app. Those pages did not render in the integration environment, so their detailed instructions could not be inspected. Public marketing pages are not a substitute for the developer contract. Public product pages also illustrate endpoint examples that have differed from the changelog. Do not guess endpoint paths, authentication headers, request bodies, response schemas, signature algorithm/header, event IDs or retry semantics. The actual sandbox OpenAPI/schema and examples must be the source of truth.

## Foundation implemented
- Additive provider metadata on existing payments while preserving legacy provider columns/history.
- Server-only provider operation journal with idempotency key, request fingerprint and operation outcome.
- Server-only webhook inbox with event deduplication and payload digest.
- Server-only verification-result cache storing provider status only, not raw identity data.
- Provider hold expiry and funding instruction expiry fields.
- Live flag remains false; no credentials stored; no API calls or funds movement.

## Target flow
1. Buyer and seller agree and snapshot exact order terms.
2. Buyer and all payees pass required provider verification.
3. Backend creates a provider transaction with a stable idempotency key.
4. Buyer pays the provider-issued bank transfer account directly.
5. A verified webhook plus provider status/amount reconciliation marks funds confirmed.
6. Seller dispatches; buyer inspects and accepts or opens a dispute.
7. Authorized backend operation releases only the approved amount to verified recipients.
8. An evidence-based dispute outcome may trigger partial/full release or refund only against funds still held.
9. Under-review/compliance hold blocks movement until provider clearance.
10. Reconciliation runs continuously and escalates approaching 90-day expiry.

## Server-side security rules
- Keep secret keys and webhook verification secrets in Supabase secrets, never browser code, source control or logs.
- Never store raw NIN/BVN/CAC documents or full bank account numbers in provider metadata.
- Verify webhook signatures over the exact raw request body using only the documented EscrowPay algorithm.
- Deduplicate provider events and enforce amount, currency, transaction, order and status matching.
- Persist an operation intent before calling the provider; use stable idempotency keys. If response is ambiguous, reconcile status before retrying.
- Treat provider event payloads as untrusted until signature verification and reconciliation pass.
- No client-side ability to mark a payment funded, release funds or refund.

## Remaining gates before API implementation
1. Obtain current sandbox OpenAPI specification or exact request/response examples for create, retrieve/status, release, partial release, refund, identity/business verification, checkout-button and webhook signature validation.
2. Confirm API Services Agreement, fees, liability, custody, refund, data-processing and support/SLA terms.
3. Build provider adapter and webhook handler to the actual contract; add sandbox integration tests.
4. Isolate every legacy wallet/deposit/withdrawal/ledger/scheduled settlement path from marketplace orders.
5. Complete legal/security review and only then provision live secrets and enable production checkout.

## Server-side environment placeholders
- ESCROWPAY_API_BASE_URL
- ESCROWPAY_SECRET_KEY
- ESCROWPAY_WEBHOOK_SECRET (only if issued and documented by provider)
- TES_ESCROWPAY_ENABLED=false

Never share secret credentials in chat or source control.
