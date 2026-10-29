# Integrations, credentials and what was verified

Nothing below was run against a live or sandbox account in this build. "Verified" means a provider's public documentation was read and the code follows it; "Unverified" means it could not be read, so no claim is made.

| Capability | Provider (candidate) | What it needs from you | Documentation status |
|---|---|---|---|
| Card, bank transfer, top-ups, payouts | Paystack | `PAYMENT_PROVIDER=paystack`, `PAYSTACK_SECRET_KEY`; webhook to `payment-webhook` (`--no-verify-jwt`) | Existing integration; follows documented API; never run |
| Dedicated virtual accounts (Nigeria, Ghana) | Paystack | A registered business account with the feature enabled; `create-virtual-account` calls the customer, validation and account APIs (written from Paystack's docs, **never run**) | Read: DVAs are for registered businesses in Nigeria and Ghana; deposit event is `charge.success` with channel `dedicated_nuban`; default limit 1,000 accounts per business; inbound transfers must be approved within about 5 seconds for one bank. **Pricing is not on that page. Ask Paystack.** Receiving account number is read from the verified transaction's `authorization.receiver_bank_account_number` (Paystack's documented sample); confirm against a real sandbox event |
| Identity (ID, selfie/liveness), business registry lookup | Smile ID, Dojah, Youverify, Prembly and similar | An account, API keys, a webhook secret, and a small adapter mapping the provider's callback to the neutral envelope accepted by `verification-callback` | **Unverified.** The provider documentation could not be reached from the build environment. Choose a provider after reading its current documentation, coverage and pricing |
| Sanctions and PEP screening | A screening provider | Same as above | **Unverified** |
| Bank account name check | Paystack resolve-account (existing) | Same Paystack key | Existing; never run |
| Notifications | WhatsApp Business, Telegram | See `supabase/README.md`. **Disabled by default** | Existing; never run |
| Voice and video | Daily | `DAILY_API_KEY`, `DAILY_DOMAIN` | Existing; never run |
| Geocoding | Existing provider in `geocode-address` | per `supabase/README.md` | Existing; never run |
| Street map and routing | A tile and routing provider (not chosen) | Account, key | **Not integrated** |
| Exchange rates | A rate source (not chosen) | An administrator records rates today | **Not integrated** |

## New secrets and settings
| Name | Used by | Notes |
|---|---|---|
| `VERIFICATION_WEBHOOK_SECRET` | `verification-callback` | Shared HMAC secret. Header `x-tes-signature`, hex HMAC-SHA256 over the raw body. Without it the function answers 503 |
| (existing) `SUPABASE_*`, `PAYSTACK_SECRET_KEY` | all | unchanged |

## Edge Functions added or changed
`execute-dispute-task`, `dispute-apply-hold`, `verification-callback` (`--no-verify-jwt`), `verification-doc-url`, `open-dispute` (now creates the formal case), `payment-webhook` (uses `deposit_record`, handles virtual-account deposits), `request-withdrawal` (verification gate).
