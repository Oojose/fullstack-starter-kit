# TES Marketplace Business Rules — EscrowPay conditional-settlement model

**Status:** implementation specification for Pernicus Ltd / TES. Publish only after EscrowPay agreement, sandbox validation and legal review.

## 1. Platform role and payment boundary
TES provides marketplace discovery, order formation, participant communications, delivery coordination, evidence capture, dispute administration and marketplace support. Pernicus Ltd operates TES as a marketplace brand. EscrowPay Business API is the intended conditional-settlement provider. Its public materials state that Rubies Microfinance Bank holds transaction funds and EscrowPay acts as the technology/API layer. This arrangement is subject to Pernicus's signed API Services Agreement and independent legal review. TES must not receive or record customer purchase funds as its own wallet balance.

A seller subaccount is a EscrowPay payout destination under TES's primary Paystack integration; it does not make the seller an independent Paystack merchant. TES remains responsible to Paystack for the obligations stated in its merchant agreement, including chargebacks, disputes and evidence.

## 2. Listing and pre-purchase verification
Before the buyer commits:
- The listing/order summary must identify the seller, exact goods/services, quantity, unit price, condition/grade, specifications, included items, exclusions, delivery method, delivery fee payer and agreed delivery terms.
- The buyer must be able to ask questions and obtain clarifications.
- Material representations and the agreed specification are snapshotted to the order.
- Buyer confirms that they have reviewed the description and terms before checkout.
- Seller confirms the order and the same commercial terms before checkout is enabled.
- No payment is initiated until the seller is active for marketplace split settlement and the order is accepted by both parties.

## 3. Payment and commission
- Do not enable the current Paystack split checkout for TES orders that promise seller payment only after buyer delivery confirmation.
- Standard split settlement routes the seller share to the subaccount and is not delivery-conditional.
- A future payment model must disclose the actual settlement timing and refund funding before buyer consent.
- The amount, currency, commission and seller share are calculated server-side; client-calculated amounts are never trusted.
- Do not create a checkout when the seller subaccount is missing, unverified, suspended, or the Paystack secret/configuration is unavailable.
- A successful redirect is not proof of payment. Verify signed webhook and server-to-server transaction verification; enforce reference uniqueness, amount/currency matching and idempotency.
- Payment success, provider settlement and order delivery/acceptance are separate states.
- The current Paystack split integration is hard-disabled; its webhook must not mark orders funded or paid.
- Do not promise buyer-confirmed release until a provider supports and approves it in writing.

## 4. Delivery and optional transporter
- Transport is optional; buyer and seller may arrange collection or another mutually agreed handover.
- If transport is used, the seller selects a transporter they know or have independently vetted. TES does not represent the transporter as guaranteed safe.
- The buyer must agree to the selected transporter before dispatch.
- Buyer and seller record who pays: buyer, seller or shared. Buyer is expected to pay directly in the ordinary case, but this is negotiable.
- Transport charges are not included in TES checkout or split unless Paystack separately approves that exact model in writing.
- Record transporter identity/contact as necessary, agreement, pickup, handover evidence and delivery receipt. Minimise exposure of sensitive contact and location information.
- TES does not collect, hold or pay transport fees.

## 5. Inspection, acceptance and rejection
- Buyer inspects the goods before acceptance and records quantity, condition and any mismatch.
- Buyer may reject before acceptance where the delivered item is materially not the agreed item/specification, is missing, short, damaged, or otherwise materially non-conforming.
- Rejection opens TES's existing dispute workflow; it does not automatically create a refund or reverse a Paystack payment.
- Seller is notified and can confirm the return/rejection or contest it. TES records both parties' evidence and administers the dispute.
- Where a return is agreed or directed, the parties record safe return logistics and who bears the return cost before goods move.
- A routine return/refund is not submitted to Paystack until the seller has explicitly confirmed the return and the return arrangement is recorded. If the seller contests, TES dispute resolution reviews the evidence; no automatic refund is initiated merely because a dispute was opened. Any outcome required by mandatory law, fraud/safety handling or a competent authority must be handled separately and lawfully. All provider refunds remain subject to Paystack's rules and available refund funding.
- Once the buyer affirmatively accepts the goods, TES's ordinary change-of-mind return/refund window closes. This does not waive mandatory rights/remedies for fraud, latent defects, safety issues, statutory consumer protections, or other non-waivable legal obligations.

## 6. Refunds and chargebacks
- Refunds may only be initiated against funds still held by EscrowPay. Released funds cannot be recovered through EscrowPay.
- Refunds go to the original paying account; TES must not ask the buyer to provide a different destination account.
- Seller confirmation is required for ordinary return arrangements. If contested, TES dispute resolution reviews evidence and records a reasoned outcome.
- Only authorized server-side operations may instruct a full/partial provider refund or release after review.
- Store provider operation ID, amount, status, timestamps and a minimal redacted response; reconcile asynchronous results and failures.
- Never credit an internal TES wallet to imitate a provider refund.
- TES responds to Paystack chargebacks/disputes with order terms, listing snapshot, buyer/seller confirmations, payment records, delivery evidence and dispute history.
- Seller agreement must define reimbursement/indemnity for seller-caused refunds, chargebacks, fraud and non-conforming goods, subject to law.

## 7. Seller onboarding
- Collect seller's true legal name/business name, contact details, business type and required KYC information.
- Obtain explicit seller agreement to marketplace terms and Paystack subaccount payout terms.
- Verify bank account ownership/name with Paystack before creating a subaccount.
- Create subaccount server-side and store only required provider identifiers and verification state.
- Do not store seller's full bank account number in a new general-purpose table; reuse protected payout profile storage.
- A seller is not checkout-eligible until Paystack confirms the subaccount is verified/eligible.
- Do not claim bank-name resolution alone is full identity verification or AML screening.

## 8. Admin controls
Admin can review listings, seller onboarding, order evidence, disputes, refund eligibility, payment status, provider reconciliation, risk alerts and audit history. Admin cannot mark a TES ledger allocation as a real refund or seller payout. An admin dispute decision records an outcome; a separate provider refund operation must confirm the actual provider result. High-risk actions require MFA, role checks, reason codes and immutable audit records.

## 9. Required customer acknowledgements
Buyer checkout acknowledgement:
"I have reviewed the seller, goods/services, quantity, condition, specifications, price and delivery terms. I understand that this is an order request, not proof of payment. Before I pay, TES must disclose the payment provider, exact settlement timing, and whether buyer acceptance can affect seller payment. I will inspect the goods before acceptance and report a material mismatch promptly. Once I accept the goods, ordinary change-of-mind returns are not available, subject to applicable legal rights."

Seller order acknowledgement:
"I confirm that I can supply the goods/services exactly as described and agree to the recorded price, specifications, delivery arrangement and applicable marketplace terms. I understand that accepting this order does not mean payment has been made. Before checkout, TES must disclose the approved payment arrangement and exactly when my proceeds become payable. I will cooperate with delivery evidence, complaints, lawful refunds and seller-recovery obligations under the seller agreement."

Transport acknowledgement:
"The transporter is selected by the seller and accepted by the buyer. The buyer and seller have agreed who pays the transporter directly. TES does not select, insure, employ, guarantee or hold money for the transporter."

## 10. Launch gates
Do not enable live checkout until: (a) Paystack business activation is complete; (b) Paystack confirms the exact split configuration, fee bearer, refund funding, and seller subaccount eligibility; (c) seller and buyer agreements are approved; (d) Nigerian legal review confirms the marketplace's actual role and required consumer/KYC/AML obligations; (e) sandbox payment, webhook, refund and chargeback tests pass; (f) operational refund liquidity and seller recovery procedures are documented. Low volume is not an exemption.
