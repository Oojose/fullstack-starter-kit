# TES — trust-gap marketplace: full user journeys

## The core problem this solves
Buyer and seller find each other anywhere — a WhatsApp forward, a Telegram group, in person,
word of mouth. Neither has to be on TES first. What TES actually sells is the **trust layer**:
money doesn't move until both sides have committed, delivery is independently tracked by a
third party (the agent), and everything either side says is on permanent record. The product
is the escrow + verification + logistics-coordination layer, not the discovery layer — TES
doesn't need to compete with "how buyer and seller found each other."

That reframes a few earlier decisions correctly rather than changing them:
- Click-to-contact into WhatsApp/Telegram is the *onramp*, not a side feature — it's
  how someone who isn't on TES yet still gets pulled into a documented transaction.
- Any of the three roles being able to create a deal is the entry point regardless of
  who originated contact outside the app.
- The honesty about not being able to auto-capture WhatsApp/Telegram calls matters
  even more here, because a lot of real negotiation will happen on those channels before anyone
  opens TES.

## End-to-end journey (the scenario you described, broken into stages)

### Stage 0 — Discovery (outside TES)
Buyer and seller connect however they connect. One or both may not have TES installed yet.

### Stage 1 — First contact lands in TES
Whoever initiates (buyer, seller, *or* an agent who's brokering) creates a deal naming the
other party. If the counterparty has no TES account, the invite goes out over WhatsApp/Telegram
with a deep link — click-to-install, same pattern as a Stripe payment-link or a DoorDash
merchant invite. **Design decision**: the deal exists, and the conversation is logged, even
before the counterparty has downloaded anything — the Edge Function creates the conversation
immediately; the counterparty just can't *reply inside TES* until they sign up. This matches
"later on download" in your description.

### Stage 2 — Terms agreed
Deal carries: item/service description, price, currency. Whichever side didn't propose it
reviews and **accepts the deal terms** — this is a new explicit step (earlier deals had no
terms-acceptance gate; this phase adds one). Accepting creates the linked order at `SUBMITTED`.

### Stage 3 — Deposit (buyer commits funds)
Buyer deposits the agreed amount. This is new: conflated "order accepted" with
"funds moved." Real escrow needs these separated — **this phase actually uses the `APPROVED`
and `FUNDED` states that existed in the order state machine since but were never
reached** (the simpler buyer-direct-order path jumped straight to `IN_FULFILLMENT`). Now:
- Buyer deposits → order moves `SUBMITTED → APPROVED`, payment status becomes `processing`
  (funds escrowed, not yet released to anyone).
- **Seller confirms the deposit** → order moves `APPROVED → FUNDED`. This is the literal
  "contract is now set" moment you described — both sides have now committed something.

### Stage 4 — Agent matching (automatic)
The moment an order reaches `FUNDED`, TES looks for a delivery agent:
- Filter candidates by **service city matching the seller's pickup city** (not the buyer's
  city — the agent needs to be able to reach the seller first).
- Filter by vehicle capability suitable for the order (see delivery-mode logic below).
- Filter by `is_available`.
- Offer the job to the top N candidates (an actual ranked-matching algorithm — by rating,
  response time, proximity within the city — is a problem; this phase does simple
  city + capability + availability filtering and offers to everyone who matches, first-accept
  wins, which is honest about what it is: a v1 dispatch, not an optimized one).
- First agent to accept gets assigned; the rest of the offers expire. Order moves to
  `IN_FULFILLMENT` with `agent_id` now set.

### Stage 5 — Distance & ETA (automatic)
Computed the moment the order has both a seller pickup location and a buyer delivery location
(doesn't need to wait for agent assignment):
- **Same city** (distance under a threshold, default 25km): show a tight ETA in minutes —
  "~15 min", "~40 min" — based on distance ÷ an assumed average speed for the delivery mode.
- **Cross-city**: show hours, not minutes, and — critically, matching what you described —
  **don't pretend precision past a point.** Past a distance threshold (default 80km) TES shows
  a *range*, not a false-precision number, and explicitly tells the agent to negotiate the real
  timeframe with buyer and seller. That negotiation happens in the deal/order's conversation
  (already built) — it's recorded the same way everything else is, which is what
  "the app document such conversation and agreement" means concretely: no new mechanism needed,
  just using the communication timeline that already exists.

### Stage 6 — Fulfillment (already built)
Seller marks shipped → agent posts checkins → seller marks delivered → buyer confirms →
payment settles, releasing funds. Unchanged by this phase.

### Stage 7 — Money splits at settlement (new)
At the same `confirm-delivery` moment that already releases payment to the seller, TES now
also:
- Pays the agent their delivery fee, per whatever payer configuration was set at order
  creation (seller pays it / buyer pays it / split / platform absorbs it) — "an option," as you
  said, decided per order (defaulting to a sensible choice, overridable).
- Takes the platform's commission off the top of the *deal value* (not the delivery fee) —
  this is the "system takes a percentage cut from every deal" piece.

## Role-by-role journey (revised)

### Buyer
1. Discovers goods (anywhere).
2. Receives or creates a deal naming the seller.
3. Reviews terms, **accepts the deal**.
4. **Deposits funds** — this is now a distinct, visible step with its own UI, not implicit in
   order creation.
5. Tracks: deposit confirmed → agent assigned → distance/ETA shown → shipped → delivered.
6. Confirms receipt or disputes (unchanged).
7. Can message or call (WhatsApp/Telegram/in-app) the seller *and now the agent* at any point
   after assignment — previously the buyer-agent relationship had no direct contact surface.

### Seller
1. Lists what they're selling to whoever they're already talking to (outside TES), or someone
   finds them.
2. Creates a deal, or accepts one a buyer/agent proposed.
3. **Confirms the deposit** once the buyer has paid in — this is the seller's half of "contract
   is set."
4. Marks ready for pickup — this is what "based on the readiness of seller" (your phrase) keys
   off: agent matching happens at `FUNDED`, but the agent's offered pickup window respects a
   seller-set "ready at" time/date, not an assumption that the seller is ready instantly.
5. **New: can watch agent movement** and now also sees the computed
   distance/ETA and knows ahead of time roughly what it'll cost in delivery fee.
6. Ships, gets paid, same as before.

### Agent (the role that changes most this phase)
1. **Registers a delivery profile**: vehicle type (bike / bicycle / car / van / truck), service
   city, availability toggle. This is the registration-time "option" you described.
2. Goes idle, available for matching.
3. **Receives delivery offers** — a new queue, not the existing Deals list (Deals is the
   *brokering* role; this is the *fulfillment* role; an agent can do either or both, they're
   not the same inbox).
4. Accepts or declines an offer. Accepting assigns them to the order.
5. For long-distance jobs, negotiates the real delivery window with buyer/seller — recorded in
   the order's conversation.
6. Does the existing checkin/shipment flow.
7. Gets paid their delivery fee at settlement, per whatever payer split was configured.

## Delivery fee model (your "this will be an option" requirement)
Set **per order**, at the point the deal's terms are being finalized (before deposit), with a
sensible default so nobody's forced to think about it:

| Payer model | What it means |
|---|---|
| `seller_pays` | Delivery fee deducted from the seller's payout at settlement (default) |
| `buyer_pays` | Delivery fee added on top of what the buyer deposits |
| `split` | 50/50 between buyer's deposit and seller's payout (ratio configurable later) |
| `platform_absorbs` | TES eats the delivery fee — a growth/promo lever, not something sellers/agents should assume |

Fee itself is a function of **distance, delivery mode, and city** — not a flat rate. This phase
implements a simple tiered calculation (see `src/lib/delivery/fee.ts`): a base fee per mode plus
a per-km rate, with same-city vs cross-city multipliers. This is explicitly a v1 pricing table,
not a real market-rate pricing engine — real pricing would eventually want admin-configurable
rules (closer to the "Oracle/Palantir enterprise" rigor you asked about last phase), which is
exactly the kind of thing that deserves its own `delivery_pricing_rules` table and admin UI
rather than being hardcoded — flagged as a concrete recommendation, not pretended away.

## Platform commission
A percentage of the **deal/order value** (not the delivery fee), taken at settlement, same
moment payment releases to the seller. Default rate is configurable (not hardcoded per-order
the way delivery fee is) — it's a platform-wide economics decision, not something a buyer/seller
negotiate per transaction.

## What I deliberately did NOT build this phase (and why)
- **Real geocoding.** "Seller's location" and "buyer's delivery location" need actual
  lat/lng — this phase adds the columns and the distance math, but something has to populate
  real coordinates (Google Maps/Mapbox geocoding API, or the person picking a point on a map).
  That's a real integration requiring a real API key and billing account; out of scope to fake.
- **Ranked/optimized agent matching.** City + capability + availability filtering, first-accept
  wins. A real dispatch system (closest agent first, rating-weighted, surge-aware) is a
  meaningfully bigger system — correctly scoped as later work, not something to half-build.
- **Admin-configurable fee/commission rules.** Hardcoded defaults with documented override
  points, not a rules engine with a UI. Flagged above as the natural next step.
- **Multi-currency delivery fee conversion.** Assumes delivery fee is in the same currency as
  the order.

## Implementation status (this phase)
Everything described above is built — schema, Edge Functions, repositories, and UI — but
**unexecuted**, same caveat as every phase before this one: no live Supabase project here to
run it against. What's real vs. simplified:
- The distance/fee math (`supabase/functions/_shared/delivery.ts`) has actual unit tests
  (`tests/unit/delivery.test.ts`) that don't need a database — highest-confidence part of this
  phase.
- `create-deal`, `accept-deal`, `deposit-funds`, `confirm-deposit`, `accept-delivery`,
  `decline-delivery` are all written but, like every Edge Function so far, not run.
- Demo mode (`mock-db.ts`) implements the full flow too, including matching, so the whole
  journey is click-through-able without a backend — but it's a single-persona simulation (see
  that file's comments), not a stand-in for real two-sided acceptance.
