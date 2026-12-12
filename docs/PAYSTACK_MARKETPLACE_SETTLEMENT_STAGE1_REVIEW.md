# TES Paystack Marketplace Settlement — Stage 1 Review

**Status: design review only. No production payment behavior is changed by this document.**

## Decision

Do not implement or advertise the proposed flow as "zero custody" yet. Paystack supports subaccounts and multi-split payments, but ordinary split settlement is not evidence that Paystack will hold the funds until TES sends a delivery-confirmation release instruction. The proposed `metadata.hold_settlement` field is application metadata only; it does not activate a Paystack settlement hold.

Before any split checkout is enabled, TES must obtain written confirmation from Paystack for all of the following:

1. Whether the TES merchant account and business category are eligible for deferred settlement / settlement holds.
2. Whether the hold applies to every subaccount share in a multi-split transaction.
3. The exact supported API or dashboard control that releases the held settlement, including whether it is per transaction or per split leg.
4. Maximum hold duration, settlement timing, refund/chargeback handling, fees, and what happens if a subaccount is inactive or fails verification.
5. Whether Paystack approves TES's specific marketplace model: buyers discover/list/accept offers and transact inside TES, with sellers, sourcers and optional transporters fulfilling the order.

Do not infer approval from a successful test transaction or from the availability of the Subaccount and Split APIs.

## What current TES code already does

The existing application is not a blank slate:

- `orders` stores buyer, seller, order status, amount, delivery, inspection and settlement timestamps.
- `payments` stores the payer/payee, rail, amount, currency, provider reference and payment status.
- `order_items` and `order_events` already support order details and an order event trail.
- `payment-webhook` verifies Paystack's raw-body HMAC signature and verifies a successful transaction server-to-server before it credits a top-up intent or processes a dedicated-account deposit.
- Delivery handover and inspection flows already exist. The delivery-agent handover endpoint records evidence and moves the order to buyer review; it does not itself settle funds.
- TES also has wallet, ledger, deposit and withdrawal functionality. Therefore a zero-custody marketplace settlement path must be isolated from those wallet flows; it cannot be claimed for the whole platform merely because one checkout uses Paystack splits.

The existing order lifecycle and ledger must remain the source of truth until a separate, reviewed marketplace settlement path is built and tested.

## Corrections to the supplied proposal

### 1. Split payload

Paystack's current split documentation describes:
- one subaccount via the `subaccount` transaction parameter;
- multiple subaccounts via a saved split or dynamic split;
- flat split shares expressed in the currency's subunit (kobo for NGN);
- the main merchant account receiving the remainder.

The supplied `split: { type, bearer_type, subaccounts }` object inside `transaction/initialize` must not be copied into production without matching it to the current API schema. In Paystack's documented multi-split flow, create/manage the split and pass the resulting split code to the transaction. Keep a provider adapter so API shape changes do not leak into order logic.

### 2. No invented release endpoint

The supplied document does not identify a documented release-settlement endpoint. A boolean in metadata is not a release command. No `release-settlement` function, cron, webhook branch, or UI action should be created until Paystack gives TES the exact approved mechanism.

### 3. Refunds are not guaranteed to refund a specific split leg

Paystack's Refund API accepts the original transaction reference and an optional refund amount. That does not, by itself, guarantee that a refund can target only one subaccount leg or that a previously settled subaccount can be debited. Do not implement the proposed "refund seller leg, release transporter leg" behavior until Paystack confirms the exact funding and settlement mechanics in writing.

A refund must be tracked as a provider operation with a unique reference and verified webhook/status result. A successful API response that says a refund is pending is not proof the buyer has received the money.

### 4. Transporter compensation is a commercial choice, not an automatic split

TES's intended model permits all of these:
- buyer pays the transporter directly/off-platform;
- seller pays the transporter;
- seller includes the transport cost in the final offer and pays the transporter;
- transporter is not part of the online payment at all.

The order must record who is responsible for the transport fee and whether it is included in the buyer's total. Only include a transporter as a Paystack split participant if the commercial agreement and Paystack-approved flow explicitly make them a payee on that transaction. Do not double-charge a buyer or pay the same transport fee twice.

## Target design after written Paystack approval

Keep the current order as the aggregate and add an independently auditable participant/payment-leg model. Proposed fields (not yet migrated):

- order ID, participant user ID, role (seller / sourcer / transporter), settlement mode (Paystack subaccount / offline), agreed amount in kobo, provider subaccount code, provider settlement state, and timestamps.
- Freeze a signed price snapshot at checkout: item amount, transport amount and payer, platform fee, payment fee bearer, total buyer charge, and each online participant's agreed share.
- Require integer kobo arithmetic. Reject negative shares and any split where the sum of online participant shares plus platform fee exceeds the buyer charge. Explicitly record the offline transport amount and payer; never silently omit it.
- A Paystack subaccount code is a provider routing identifier, not proof of identity/KYC or an independent verification badge.
- Keep provider secrets server-side. A user may request a bank-account lookup, but only the server may create/update a provider subaccount after the appropriate consent, account-name check and Paystack approval.
- Treat payment confirmation, funds held, release requested, settlement confirmed, refund pending, refund confirmed, dispute and chargeback as separate facts. Never infer a held balance from `charge.success` alone.

## Required state and safety rules

1. Verify the Paystack signature over the raw webhook body, deduplicate provider event IDs, verify the transaction server-to-server, and match reference, amount, currency and order ID before changing an order.
2. Use a database transaction / row lock for competing buyer confirmation, auto-release and dispute actions. The transition and creation of the provider operation record must be atomic.
3. Use deterministic unique operation references for release/refund requests. Retry only the same operation; never create a second refund or settlement request because a network call timed out.
4. A dispute immediately blocks any future release request. A chargeback also places the order and all unsettled legs on hold for operator review.
5. Do not release based solely on a timer if a dispute, failed handover, missing proof or chargeback exists.
6. Store delivery evidence, buyer confirmation, return handover evidence and operator decisions in the existing order event/audit trail.
7. Terminal states must reject further settlement/refund mutations. Corrections require a separately audited operator process.
8. Never claim money is "locked with Paystack" unless Paystack has confirmed the hold for that transaction. Use a neutral status such as "Payment received — awaiting provider settlement status" until then.

## Delivery and dispute rules to preserve

- Transporter handover uses the existing buyer-generated handover PIN and evidence flow.
- Direct seller/sourcer handover or freelance work needs buyer confirmation or evidence appropriate to the service.
- Buyer rejection/dispute blocks automatic settlement.
- For physical returns, record the return pickup PIN/evidence before deciding the seller refund.
- Set a maximum order/inspection timeline only after the parties agree to it and Paystack confirms the maximum permitted hold period.
- Offline transporter payments are recorded as offline obligations, not provider settlement legs.

## Implementation sequence

### Stage 1 — completed by this review
- Inspect current TES orders, payments, delivery, webhook and wallet architecture.
- Identify where the supplied proposal conflicts with current code and provider documentation.
- Keep the existing payment behavior unchanged.

### Stage 2 — after Paystack written approval
- Agree the exact settlement/hold and refund contract with Paystack.
- Finalize participant and payment-leg schema against existing order/payment tables.
- Add server-only subaccount onboarding and a provider adapter using the currently documented API.
- Add idempotent provider-operation records and atomic order transitions.
- Add webhook reconciliation for settlement/refund outcomes.
- Add tests for each participant combination and every dispute/refund race.

### Stage 3 — controlled sandbox and live pilot
- Test buyer + seller, buyer + sourcer, buyer + seller + transporter, and offline transporter combinations.
- Test partial/full refunds, duplicate/out-of-order webhooks, provider timeouts, failed subaccounts, disputes and chargebacks.
- Obtain written Paystack sign-off on the tested behavior.
- Enable a limited live pilot only after fees, terms, compliance and operational support are ready.

## Official references

- Paystack multi-split payments: https://paystack.com/docs/v2/payments/split-payments/multi-split
- Paystack split API: https://paystack.com/docs/api/split/
- Paystack subaccounts: https://paystack.com/docs/api/subaccount/
- Paystack refunds: https://paystack.com/docs/api/refund/
- Paystack refund guide: https://paystack.com/docs/payments/refunds/
