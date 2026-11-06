# Transporters you know, and automatic payout (item 4, 30 Oct 2026)

## The flow
1. **My transporters** (seller and Sourcer menus): add a name and phone number. If that number already belongs to a transporter on TES they're added to your list; otherwise TES **generates an account** for them (so they have a presence in the app and can be assigned and paid).
2. **Choose them on an order** (seller, once the order is funded): *Someone I know* appears above TES's own suggestions. No area/vehicle screening: you vouch for them.
   - On TES: the job is offered and they confirm it in the app, as before.
   - Not on the app yet: assigned straight away; buyer and seller are told.
3. **Delivery for a transporter who isn't on the app:** the seller marks shipped, then **marks delivered** (recorded as "seller attested"). The buyer then **confirms receipt**. That confirmation is still what releases the money. (A transporter on the app records the handover with the buyer's code, as before.)
4. **Their bank account:** the **buyer or the seller** types the transporter's bank and account number on the order. The **bank itself confirms the holder's name**, and it must match the name they were added under, so nobody can send the fee to their own account. Then they're set to be paid automatically.
5. **After settlement** the delivery fee goes to the transporter's wallet as before and, if an account is set, the same amount is sent to their bank account automatically. Failures leave the money safe in their wallet and tell the buyer and seller; re-entering the account retries.
6. **Taking over the account:** the person signs in with their phone number (needs Phone sign-in enabled in Supabase Auth), then confirms the last 4 digits of the account they're paid into (Settings -> Payments). Until then the account **cannot withdraw**.
7. **Sourcers:** the Sourcer (or client) can name a transporter on a sourcing request; it is recorded and shown to both. **Automatic payout for sourcing deliveries is not wired yet** (it changes the sourcing settlement split).

## What you must do
- Apply migrations `…120000` and `…130000`; redeploy Edge Functions (`add-transporter`, `set-transporter-payout`, `select-delivery-agent`, `mark-order-delivered`, `request-withdrawal`, and everything that imports `_shared`).
- Paystack: payouts/transfers must be enabled on the account; test with **test keys** first (the payout code has never run against Paystack). Automatic transfers are capped by `auto_payout_config.max_transfer_minor` (default 200,000 NGN); above that, operations review it.
- Compliance: decide whether paying unverified individuals automatically is acceptable under your licence and KYC rules. The safeguards built in are: bank-confirmed name match, per-transfer cap, rate limits, an audit trail, and no withdrawals from unclaimed accounts. Get this reviewed.
- The Terms now say people can add transporters and what is collected; a lawyer should review that wording and the Privacy policy for data about people who haven't signed up.

## Known limits
- A wrong phone number gives the account to whoever controls that number. They still can't withdraw without the last 4 digits of the account we pay, and payouts always go to the bank account the bank matched to the transporter's name.
- Auto payout applies to normal settlement. Money released by a dispute decision lands in the transporter's wallet but isn't auto-sent.
- NGN only for automatic payouts.
- Not run against a database or Paystack; screens not opened in a browser.
