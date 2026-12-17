# EscrowPay operations runbook

This runbook applies to the TES EscrowPay marketplace integration. It is an operator procedure, not authority to move funds. Keep all automatic collection, release, refund and payout switches disabled until the EscrowPay sandbox acceptance checklist has passed and the platform owner has separately approved activation.

## Operating invariants
- Treat EscrowPay as the source of truth for transaction state and held funds. Never infer funding, release or refund from a browser redirect or webhook payload alone.
- Read the transaction from EscrowPay before resolving an ambiguous outcome. Use the stored provider transaction ID and the server-side API key for the matching environment.
- Never repeat a non-idempotent provider operation while its previous outcome is unknown. Reconcile first and reuse the same idempotency key for a legitimate retry.
- A compliance or administrative hold blocks release and refund. Do not attempt to bypass, split, reroute or manually settle a held transaction.
- Preserve the buyer's receipt confirmation and inspection window. A seller is not paid merely because a delivery status changed.
- Keep transporter and additional-beneficiary amounts outside the initial pickup/seller-delivered integration until the separate provider contract is validated.

## 1. Stuck funding
Signals: payment remains processing/awaiting_funding; checkout was created but no funded event arrived; an order remains APPROVED after the buyer reports payment.
1. Locate the order and its EscrowPay transaction ID in the payment record.
2. Query EscrowPay GET /transactions/{id} using the correct test/live credential context.
3. Compare status, amount_minor, funded_minor, funding_fee_deducted_minor, currency and external reference with the TES payment/order. The provider's funded_minor is the escrow-held amount; do not substitute gross amount.
4. If status is funding_started or partially funded, leave the order unfunded and ask the buyer to follow the provider's funding instructions. Do not create a second transaction.
5. If fully funded and the mapping/amount/currency match, run the approved reconciliation path and confirm the order moves only from SUBMITTED/APPROVED to FUNDED.
6. If provider state conflicts with TES, mark for investigation, preserve evidence, and do not release funds.

## 2. Unknown provider operations
Signals: an operation journal row is processing or unknown; provider call timed out; provider accepted a request but TES did not persist confirmation.
1. Freeze retries for that operation and retain its idempotency key, request fingerprint, payment ID, order ID and baseline balances.
2. Query the provider transaction and inspect the matching releases/refunds/operations.
3. Compare provider cumulative released/refunded minor units against the journal's baseline plus requested amount.
4. If the provider confirms the exact operation, reconcile the journal to succeeded and update payment/order state from the provider's confirmed balances.
5. If provider state proves no operation occurred, retry only through the server operation path with the original idempotency key after authorization is rechecked.
6. If the outcome remains ambiguous, keep it unknown, escalate to the payment owner and EscrowPay support, and do not issue another request.

## 3. Compliance and administrative holds
Signals: provider status or flags indicate under_review, compliance_hold, administrative_hold, on_hold or held.
1. Stop release, refund and payout actions for the transaction.
2. Record the provider status, event ID, transaction ID, timestamp and relevant provider reference in the restricted audit trail.
3. Keep the operation in under_review; notify the designated compliance/platform administrator through the approved incident channel.
4. Request clarification through EscrowPay's official support/KYB channel. Supply only the minimum necessary evidence through their secure channel.
5. Resume only after the provider clears the hold and an authorized operator records the clearance. Never use an alternate beneficiary, repeated small transfers or manual ledger credit to bypass the hold.

## 4. Chargebacks, reversals and disputes
1. Preserve the provider charge/chargeback event and retrieve the transaction and charge details from EscrowPay.
2. Place the affected order/payment into a restricted review state; prevent release and duplicate refund requests.
3. Preserve order terms, receipt confirmation, inspection timeline, delivery evidence, messages and provider references with timestamps.
4. Do not debit a seller's TES wallet or promise a refund outside the provider's confirmed process. After receipt and seller release, use the formal dispute path; do not create an ordinary post-settlement refund.
5. Assign the case to an authorized administrator with MFA/AAL2. Require dual review where the policy requires it.
6. Submit evidence within the provider's deadline, record the submission reference, and reconcile the final provider outcome before closing the case.

## 5. Webhook inbox and dead-letter queue
- A duplicate event ID is expected under at-least-once delivery; deduplicate by provider event ID.
- received means retryable; processing is a leased claim; processed is terminal; dead_letter means retry budget exhausted and requires operator review.
- For a dead-letter event, verify signature metadata, event ID, transaction ID and the current provider transaction state. Do not replay the untrusted payload as an instruction.
- After correcting the underlying mapping or transient fault, replay only through the audited retry/reconciliation workflow. Preserve the original event row and attempt history.

## 6. Escalation and records
Every incident record must include order ID, payment ID, provider transaction ID, event ID (if any), environment, idempotency key (if applicable), provider state, held/released/refunded minor units, timestamps, operator identity, MFA evidence reference, actions taken and next owner. Never put API keys, webhook secrets, BVN/NIN or full bank account numbers in tickets, chat or logs.

Stop condition: if amounts, currency, transaction mapping, compliance state, operation outcome or authorization cannot be independently confirmed, stop and escalate. No operator may override this stop condition with a manual database edit.