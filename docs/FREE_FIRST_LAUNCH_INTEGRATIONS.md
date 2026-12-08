# TES free-first launch integrations

This checklist separates no-cost API capabilities from payment-processing fees and regulatory prerequisites.

## 1. Phone OTP is deferred

- New sign-up is email + password + email confirmation. It does not invoke phone SMS OTP.
- Existing phone/password sign-in compatibility is retained for legacy accounts; it does not send an OTP.
- The mobile number collected for a payment-provider customer record is not verified by SMS.
- Do not enable Supabase Auth Phone/SMS until TES chooses and funds an SMS provider.

## 2. Free Paystack bank-account name resolution

Paystack documents Nigeria's Resolve Account Number API as free. It requires a Paystack business account and server-side secret key.

1. Complete Paystack business onboarding.
2. In Paystack Dashboard, obtain a **test secret key** first.
3. In Supabase Dashboard, open **Edge Functions → Secrets** and set:
   - `PAYMENT_PROVIDER=paystack`
   - `PAYSTACK_SECRET_KEY=sk_test_...`
   - `PAYSTACK_BASE_URL=https://api.paystack.co` (optional; this is the default)
4. Deploy the `verify-payout-account` and `payout-banks` Edge Functions.
5. Test with Paystack test bank details. Confirm that the resolved bank account name matches the TES profile name.
6. Only after tests pass, replace the test key with the live secret key in Supabase secrets.

Never place `PAYSTACK_SECRET_KEY` in Lovable frontend variables, browser code, GitHub source, or a public repository.

The Resolve Account Number endpoint is free. Creating a recipient does not send a transfer. Actual withdrawals are chargeable and must remain disabled until the business accepts the transfer fees and passes Paystack's go-live checks.

## 3. Deposits and virtual accounts

Current TES production database configuration reports Paystack card, bank-transfer, and virtual-account methods as disabled, with no Nigerian virtual accounts created.

Paystack Dedicated Virtual Accounts are not a free payment rail: Paystack currently lists a 1% transaction fee capped at ₦300. Paystack also requires successful business go-live and customer validation for certain Nigerian business categories, including financial services. TES deliberately gates new DVA provisioning until Paystack confirms a compliant path that does not require paid customer identity checks.

Do not set `DVA_FREE_ONBOARDING_APPROVED=true` or bypass the identity validation gate unless Paystack has confirmed the exact business-category requirements in writing and TES has accepted the applicable transaction fees.

## 4. Payment webhooks

After Paystack approves the business and the app is ready for a controlled sandbox test, configure the webhook URLs in Paystack Dashboard:

- `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/payment-webhook`
- `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/payout-webhook`

The functions verify Paystack signatures and reconcile the transaction with the server-side intent before changing the ledger. Never credit a wallet from a browser redirect or an unverified webhook.

## 5. Withdrawal controls

- Free account-name resolution can verify that a selected bank destination's returned name matches the TES profile name.
- This is **payout-account verification only**, not BVN/NIN identity verification, AML screening, or proof of regulatory KYC.
- The account details have a 24-hour cooling-off period after creation or change.
- Real transfers remain disabled until Paystack live access and all required legal/compliance approvals are in place.
- Preserve MFA/AAL2, idempotency, ledger holds, provider reconciliation, the ₦50,000 rolling verification threshold, and anti-structuring restrictions.

## 6. Supabase and Lovable deployment

1. Keep source code and migrations in GitHub.
2. Use Lovable for frontend editing and previewing only; connect it to the same GitHub repository/branch.
3. Use Supabase Dashboard or Supabase CLI to apply reviewed database migrations and deploy Edge Functions.
4. Put server credentials in Supabase **Edge Functions → Secrets**.
5. Configure Supabase Auth **Site URL** and allowed redirect URLs to match the production Lovable/custom domain.
6. Keep email confirmation enabled. Use Supabase's built-in email delivery for early testing only; configure a reliable SMTP provider before broad production onboarding if the built-in limits are insufficient.
7. Run the Supabase production security checklist, test webhooks and reconciliation in sandbox, and only then arrange a controlled live pilot.

## 7. Regulatory launch gate

CBN's December 1, 2023 circular says Tier 1 individual accounts/wallets require a validated BVN **or** NIN; Tiers 2 and 3 require both. It also says onboarding must electronically retrieve identity information from NIBSS BVN or NIMC NIN databases. A self-entered identifier, email confirmation, or bank account-name lookup is not a substitute.

Therefore, if TES defers paid identity validation, do not launch a customer wallet, escrow/custody, or withdrawal product that requires this regulated KYC. First confirm a lawful arrangement with a CBN-licensed bank/PSP/IMTO or other appropriately licensed partner, including who performs the KYC and holds customer funds. A small daily trading limit does not waive the applicable KYC requirement.

## References

- Paystack account resolution: https://docs-v2.paystack.com/identity-verification/verify-account-number/
- Paystack pricing: https://paystack.com/pricing
- Paystack dedicated virtual accounts: https://paystack.com/docs/payments/dedicated-virtual-accounts/
- Supabase Edge Function secrets: https://supabase.com/docs/guides/functions/secrets
- Supabase function deployment: https://supabase.com/docs/guides/functions/deploy
- Supabase deployment workflow: https://supabase.com/docs/guides/deployment
- CBN Tier 1/Tier 2/Tier 3 KYC circular: https://www.cbn.gov.ng/Out/2023/PSMD/Circular%20on%20Tier%201%20Wallets%20%26%20Accounts%2C%20Guidance%20Note%20%26%20Profiling%20of%20Customers%27%20Accounts%20%26%20Wallets.pdf
