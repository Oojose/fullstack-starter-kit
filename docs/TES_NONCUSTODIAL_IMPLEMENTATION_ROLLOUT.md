# Non-custodial marketplace implementation rollout

This branch is a staged implementation proposal. It is not live and must not be merged/deployed as a complete production payment system yet.

## Added in this stage
- Buyer acknowledgement is required in the order form and is persisted server-side with a version and timestamp.
- Seller acceptance records a separate seller-terms version/timestamp.
- Additive database migration introduces Paystack seller subaccount references, payment split snapshots, optional transporter agreement fields, and provider refund workflow records.
- `create-seller-subaccount` creates a subaccount only after seller verification and a fresh bank-account name resolution. The function leaves the seller in `provider_pending`; an admin must confirm Paystack's verification in the Paystack Dashboard before the status can be activated.
- `initialize-marketplace-payment` initializes checkout using the seller's subaccount and the order's configured platform commission as a fixed `transaction_charge`. This is not an escrow hold.
- `marketplace-payment-webhook` verifies raw-body HMAC and server-to-server transaction status/amount/currency before marking the payment settled and the order funded.
- The buyer-facing order form no longer offers the crypto escrow rail.

## Required environment
- Existing `PAYMENT_PROVIDER=paystack`
- Existing server-only `PAYSTACK_SECRET_KEY`
- Optional `PAYSTACK_BASE_URL=https://api.paystack.co`
- `PAYSTACK_CALLBACK_URL` must be an HTTPS URL on the real TES app domain.
- Configure Paystack's webhook URL to:
  `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/marketplace-payment-webhook`

Never expose Paystack secret keys to the browser or commit them to Git.

## Manual Paystack subaccount activation
Creating a subaccount does not prove that Paystack has verified it. Review the seller and subaccount in Paystack Dashboard. Only after Paystack confirms the subaccount is verified/eligible may an authorized administrator set `seller_profiles.marketplace_onboarding_status = 'active'` and `paystack_subaccount_verified_at`. The new checkout function fails closed until then. Do not activate sellers based only on account-name resolution.

## Critical work still required before production
1. Replace the legacy order funding/deposit, delivery-confirmation auto-settlement, scheduled inspection release and dispute-resolution ledger paths. They currently represent internal held-fund/settlement behavior and must not remain reachable for marketplace orders.
2. Wire seller subaccount onboarding into the seller UI and build the admin verification queue.
3. Replace the old admin dispute slider/ledger allocation with a dispute outcome record and a separate Paystack refund workflow. Refunds must be funded/confirmed by Paystack; no internal wallet credit is allowed. A seller confirmation is required by TES policy before the ordinary return-refund workflow proceeds, while fraud/statutory exceptions remain subject to law.
4. Wire the buyer order detail page to `initialize-marketplace-payment` after seller acceptance; handle the returned authorization URL and verify final status from the database, not the redirect.
5. Make optional transporter selection a true opt-in. If selected, the seller nominates a transporter, the buyer explicitly agrees, and both record who pays. Transport fees remain outside TES checkout unless Paystack approves a different structure in writing.
6. Review all other order creation paths (sourcing, deals, broadcast orders and service orders) so none bypass the new terms or invoke legacy ledger funding.
7. Add automated tests for commission arithmetic, idempotency, replayed webhooks, seller subaccount eligibility, buyer/seller acknowledgements, returns and refund reconciliation.
8. Run full CI, Supabase security advisors, migration dry-run, Paystack test-mode scenarios, and legal/compliance review. No live key or live checkout until these gates pass.

## Existing data and migration safety
The migration is additive. It deliberately does not delete wallet, ledger, deposits, withdrawals or settlement records. Existing balances/transactions must be reconciled and migrated under a separately approved plan. Do not apply destructive cleanup or disable account functionality until a complete inventory and customer impact plan exists.

## Refund policy guardrail
TES may close its ordinary change-of-mind return window after affirmative buyer acceptance, but terms must preserve non-waivable statutory consumer remedies and fraud/safety exceptions. A seller's confirmation is a workflow precondition, not proof that Paystack can debit the seller subaccount. Paystack's primary-account refund funding rule must be reflected in the treasury and seller-recovery plan.
