# NGN 50,000 withdrawal verification and anti-structuring controls

## Threshold

A payout account must be verified by TES operations for every withdrawal. Identity verification is required before a user's combined NGN withdrawals exceed **₦50,000 in any rolling 24-hour window**. The threshold is strictly greater than ₦50,000; exactly ₦50,000 does not trigger identity verification by itself. Amounts are stored in kobo, so the database threshold is 5,000,000 minor units.

For business verification cases, both identity and business verification must be passed before the rolling total can exceed the threshold. The existing withdrawal tier and platform daily caps remain in force as additional limits.

## Anti-structuring controls

The database checks all requested, processing, and completed NGN withdrawals in the rolling 24-hour window. A per-profile row lock serializes concurrent requests, so two simultaneous sub-threshold withdrawals cannot both pass using the same stale total.

A single withdrawal or a rolling total above the threshold is rejected before any ledger hold or payment-provider call when the required verification is missing. A pattern of three or more individually sub-threshold withdrawals crossing the threshold, or another sub-threshold attempt after an identity-verification refusal while the required verification is still missing, creates an automated `withdrawal_structuring` risk flag, a critical security event (and operator webhook alert when configured), and an audit-log entry. The request is recorded as rejected and all further withdrawals are held. While the flag is active, new debits from the user's available wallet balance (including new wallet-funded orders and transfers) are also blocked at the central ledger function. Existing reserved-order settlements and already-pending payout completion or release are left intact.

A hold can only be resolved through the platform-admin RPC, which checks platform-admin status and a current AAL2/MFA session and requires a review note. Resolution is audited. After a human review, the same rolling window is not automatically re-flagged, but the identity-verification threshold still applies.

## Scope and limitations

These controls cover user-initiated NGN withdrawals from a TES wallet to a payout account. They do not replace a licensed AML programme, sanctions screening, provider monitoring, or cross-account/device/beneficiary correlation. The application cannot claim to detect every laundering pattern across multiple accounts or external financial institutions without those additional signals and compliance integrations.

No payout rail is enabled by this migration. Existing provider enablement, payout-account ownership checks, MFA/AAL2 rules, ledger holds, idempotency, reconciliation and settlement behavior remain unchanged.
