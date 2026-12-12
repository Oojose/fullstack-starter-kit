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

## Target flow and architecture decisions
1. Buyer and seller agree and snapshot the item/service, price, condition, delivery terms, inspection window, fees and parties before checkout.
2. Buyer, seller and any recipient who will be paid through EscrowPay complete the provider's required one-time verification. The supplied implementation notes indicate onboarding requires NIN or BVN plus date of birth for individuals; send these directly to the server-side onboarding function and EscrowPay, and do not persist the raw identifiers or date of birth in TES. Persist only the provider party reference and verification outcome. Confirm the exact onboarding payload from the sandbox contract.
3. Backend creates one EscrowPay transaction for the order, with manual release/refund policy, stable idempotency key and a server-calculated amount. Use the provider's transaction commission field for TES commission only after its exact unit and fee calculation are confirmed; the supplied implementation notes refer to `marketplace_commission_bps`.
4. Buyer pays the provider-issued bank transfer account directly. Card, Paystack, TES wallet and manual transfer must not be shown as equivalent protected checkout methods.
5. A signature-verified webhook is only a notification. The processor fetches `GET /transactions/{id}` and validates transaction/order reference, amount, currency, payer and state before marking the order funded.
6. Seller dispatches only after confirmed funding. Buyer inspects and accepts or opens a dispute.
7. Release/refund/partial-release operations are server-side, idempotent and amount-bounded. No automatic release timer is enabled.
8. If a transporter is agreed before transaction activation and the provider contract supports multiple beneficiaries, include the verified transporter in the initial recipient schedule (up to the provider limit). If the transporter is chosen after activation, do not assume beneficiaries can be edited: create a separate delivery-fee transaction, subject to provider confirmation, and make dispatch contingent on its funding. Record who pays the delivery fee and the agreed amount.
9. An evidence-based dispute outcome may trigger partial/full release or refund only against funds still held. Refund destination is the original payer only.
10. A provider under-review/compliance hold blocks money movement until provider clearance. Reconciliation runs continuously and escalates well before the 90-day expiry.

## Onboarding and data minimisation
- Collect date of birth and NIN or BVN only in a dedicated authenticated onboarding form; never place them in URL parameters, analytics, client logs, database profile fields, order snapshots or webhook payload storage.
- Submit identity data to TES's authenticated Edge Function over TLS; the function forwards it to EscrowPay and discards the request body after processing. Do not log request bodies or provider responses containing identity data.
- Store only provider party ID, verification method, status, name-match outcome, timestamp and a minimal provider-safe reference. Restrict the verification cache to server-side access.
- For businesses, use the provider's CAC/business verification flow; an individual's NIN/BVN check is not business KYB.
- Verify every buyer and every paid recipient, not only users over TES's internal ₦50,000 fraud threshold. Never permit transaction splitting or wallet top-ups as a verification bypass.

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

## Applied Supabase migration history
The migration filenames in this branch match the versions recorded by the connected Supabase project: `20261210154026_escrowpay_provider_foundation`, `20261210154114_escrowpay_verification_lifecycle`, and `20261212140712_noncustodial_marketplace_foundation`. Keep these version prefixes unchanged; do not reapply or rename them without reconciling the remote migration history.
