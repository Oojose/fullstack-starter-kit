# TES Marketplace Business Rules — EscrowPay conditional settlement

**Status:** implementation specification for PERNICUS LTD / TES. Do not publish as a live payment promise until the EscrowPay API Services Agreement, sandbox validation and Nigerian legal review are complete.

## 1. Platform and payment boundary
PERNICUS LTD operates TES. EscrowPay Business API is the intended conditional-settlement provider. EscrowPay's public partner materials state that Rubies Microfinance Bank holds buyer funds in designated accounts and EscrowPay supplies the API layer. This is subject to the signed API Services Agreement and independent legal review. TES must not receive customer purchase funds into its own wallet or describe an ordinary bank transfer, Paystack payment, card payment or manual payment as EscrowPay-protected.

## 2. Buyer, seller and participant verification
- Every buyer and every payee (seller, service provider, and any transporter paid through the provider) must complete the verification required by EscrowPay before transacting.
- Individual verification is by provider-supported NIN or BVN; business payout verification uses the provider's CAC process where applicable.
- A seller's payout account name must match the provider-verified person or business. A payout account change must respect provider security checks and any delay.
- TES stores only the provider verification result, status, method, reference and minimal safe metadata. Never store raw NIN/BVN numbers, ID documents or full bank account numbers in provider integration tables.
- Verification is mandatory for all EscrowPay participants; do not create a lower-value bypass or split transactions to avoid checks.

## 3. Order agreement and checkout eligibility
Before checkout, snapshot seller, goods/services, quantity, price, condition, delivery method, delivery-fee payer, inspection terms and any agreed transporter. Buyer and seller must accept the same terms. Server-side code calculates amounts and commission; never trust client totals.
- Create one provider transaction for one buyer and one order. EscrowPay states different buyers cannot fund the same transaction and one payment cannot fund multiple transactions.
- Checkout is disabled if buyer/seller verification is incomplete, a participant is suspended or under review, order terms are not accepted, amount exceeds the active provider tier, or provider integration is disabled.
- Public partner materials state Tier 1 is up to NGN 3,000,000 per transaction; confirm current limits in the signed agreement.
- Show provider-issued bank transfer instructions only after the server successfully creates the provider transaction. Funding instructions are short-lived; never expose them in public/browser-readable records or logs.

## 4. Funding and payment state
- EscrowPay funding is by bank transfer from a Nigerian bank account. Do not offer card funding for a payment advertised as conditional settlement.
- A browser redirect, checkout-button click, client callback or unverified webhook is never proof of payment.
- Only a webhook whose signature is validated using the documented provider algorithm, followed by server-to-server status/amount/currency/reference reconciliation, may mark a payment funded.
- Handle duplicate, delayed and out-of-order webhooks idempotently. A provider compliance hold or under-review state blocks release/refund retries until provider clearance.
- Keep provider funding, order delivery, buyer acceptance and release as separate states.

## 5. Delivery, inspection and acceptance
- Seller dispatches only after provider funding is confirmed.
- Buyer inspects goods/services and may reject before acceptance if materially different from agreed description, missing, short, damaged or otherwise materially non-conforming.
- Rejection opens TES dispute handling; it does not itself prove a refund has occurred.
- Seller may confirm a return arrangement or contest it. TES records evidence and a reasoned decision.
- Optional transporter: seller proposes/selects a transporter; buyer explicitly agrees before dispatch. Parties record whether buyer, seller or both pay. A transporter paid through EscrowPay must be verified and included in the provider-approved recipient arrangement. Do not route transport money through an undocumented rail.

## 6. Release, refund and dispute controls
- Release only after buyer acceptance or a documented, authorized dispute outcome, with no open dispute, return hold, provider compliance hold or other risk restriction.
- All release/refund/partial-release operations are server-side, amount-bounded, idempotent and audited. Never expose provider credentials to the browser.
- Refunds may only use funds still held and go to the original payer's verified bank account. Do not ask the buyer for a replacement refund destination.
- Released funds cannot be refunded through EscrowPay. Never promise TES can reverse a completed payout.
- EscrowPay states a transaction may remain held for up to 90 days. TES must track actual provider expiry and resolve or escalate well before it; never assume a hold can continue indefinitely.
- Do not automatically release on a timer. Do not automatically retry an ambiguous money-moving request. Reconcile provider status first.
- Once buyer acceptance and provider release are confirmed, ordinary change-of-mind returns are not offered, subject always to mandatory statutory consumer rights and remedies.

## 7. Legacy payment isolation
Paystack, TES wallet, deposits, withdrawals and ledger functions are legacy/non-marketplace capabilities until separately audited. They must not fund, settle, refund or represent escrow protection for an EscrowPay marketplace order. Preserve historic Paystack records for audit; do not delete them as part of this migration. Any complete Paystack removal requires a separate inventory and migration of every remaining product dependency.

## 8. Admin and audit
Admin can review orders, evidence, disputes, provider status, verification state and reconciliation exceptions. Admin decisions are not proof of a provider payout/refund. Only reconciled provider responses update provider money state. High-risk actions require role checks, MFA/second-step controls, reason codes and immutable audit history.

## 9. Required launch gates
Do not enable live checkout until business verification is complete; the current sandbox API contract and webhook signature method are implemented and tested; API Services Agreement and commercial terms are signed; legal review covers Pernicus's independent regulatory, consumer, AML/KYC and data-protection obligations; provider bank-custody, refund, liability, data-processing and service-level terms are clear; duplicate/out-of-order webhooks, under-review, amount mismatch, release/refund races, partial operations, outages and 90-day expiry are tested; and every legacy marketplace payment path is isolated.
