# One account, several roles — and broadcast orders (item 2, 30 Oct 2026)

## The flow
1. **Buyer** opens *New order*: says what they need (free text), picks a category, quantity, the **most they'll pay per unit**, where to deliver, how long to keep it open, and how they'll pay. Optionally taps **Choose people myself** to pick from a popup of sellers/Sourcers in that area — people they've traded with first, with verified badge, trust score and on-time rate. Names only, never coordinates.
2. TES notifies every matching seller in the area (same city, or within the chosen radius of the delivery point; category or their own-words offerings must cover it; best-rated first, max 100). If **Sellers and Sourcers** was chosen, matching Sourcers (their service area covers the city/state) are notified too (max 50).
3. Each recipient sees it under **Orders → Nearby requests** (Sourcers: **Nearby requests**), with a live countdown. Sellers may accept at the buyer's limit or lower.
4. **First to accept wins.** One database UPDATE flips the request from open to claimed; everyone else is told someone was faster.
   - **Seller wins:** the order is created at once (terms accepted); the buyer gets "pay to start" and the normal escrow, delivery and handover flow follows.
   - **Sourcer wins:** the buyer gets "Continue with this Sourcer", which opens *Request a Sourcer* pre-filled and with that Sourcer first in line; confirming reserves the budget from the buyer's wallet.
5. If nobody accepts in time, or nobody is registered in the area, the buyer is told, and can resend, widen the area or pick a seller.

## One account, several roles
`profiles.role` stays the **active** role, so every permission check keeps working. `profile_roles` lists the roles the account holds. The account menu has **Act as** (switch) and **Add a role**. The database allows a switch only to a held role. Adding a role creates its basic profile (a Sourcer completes theirs on the Profile screen) and each role is verified separately by the existing verification screens.

## Privacy
Sellers/Sourcers never see the buyer's name or coordinates through a broadcast (only city and what's needed). Sellers' exact pickup coordinates stay hidden from everyone but the seller (earlier migration).

## Apply
Order: `20261030090000` → `20261030100000` → `20261030110000`, then redeploy Edge Functions (`create-order` message, shared files). The SQL was **not run** against a database when written: use a Supabase branch and the checks at the bottom of the migration (especially: two sellers claiming at once, and switching to a role you don't hold).

## Known limits
- One active role per account at a time (a second tab or phone switching role changes it for all). Separate simultaneous roles would need per-session roles; not built.
- Expiry is checked whenever anyone loads or acts on requests; schedule `select _sweep_broadcasts();` every minute (pg_cron or a scheduled function) so buyers hear about expiry promptly.
- Feeds refresh every 5 s (polling), not push. Notifications use the existing notification pipeline, including WhatsApp/Telegram delivery if configured; not tested here.
- A seller with no pickup city set, or a Sourcer with no service area, won't match by area.
- "Good ratings" in the popup means trust score, on-time rate and past orders together; there is no per-order star rating table in this codebase.
- Choosing the **transporter** after a seller accepts is item 4.
