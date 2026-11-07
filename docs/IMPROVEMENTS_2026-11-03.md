# Improvements — 3 Nov 2026 (done one step at a time)

Nothing here was built, type-checked or run against a database: the working environment had no package registry. Checked instead: every file parses, every import resolves, no unused imports, contrast computed for every colour pair, and the unit tests that can run without the app's packages (fees, email, parity, security, inbox, broadcast, next-step, no-demo) pass. **Run `bun install && bun run typecheck && bun run lint && bun run test && bun run build` before merging, and apply the new migration on a Supabase branch first.**

## Step 1 — Debug and clean
Already clean (no syntax errors, no broken imports). Removed two unused interface-only files (`integrations/telegram|whatsapp/adapter.ts`) and one unused test import. Ran the obsolete-file script from the second zip (its files were already gone).

## Step 2 — Palette, type, spacing
Black / grey / white with one green accent, both themes, every text pair ≥ 4.5:1 (computed). One `--color-accent-on-dark` token replaces seven hard-coded blue hex values. Logo SVGs, favicon, manifest colours, offline page and PNG app icons regenerated. Body 15px, corners 12px (cards) / 10px (controls), primary button is the only bold filled button, `text-wrap: balance` on headings, `touch-action: manipulation`.

## Step 3 — Service charge, first deal free, receipts
- **Model (DoorDash-style, kept to one charge):** TES service charge = the existing admin-set commission (now 3.55%), paid by the seller, **taken from the payout when funds are released, never from the deposit**, so cancelled or refunded orders cost nothing. Buyers pay no TES fee. No other charges were added; delivery fee and deal-agent commission already existed and are itemised.
- **First deal free:** a database trigger on `orders` (covers create-order, accept-deal and claimed broadcasts) sets 0% and `fee_waiver='first_deal'` for a seller's first deal; cancelled/rejected/refunded orders do not use it up; admin switch `platform_commission_configs.first_deal_free`.
- **Shown, not hidden:** notice on Create order, Propose deal and seller Home; "Free" line in the order's money breakdown; new "Fees" text in the Terms (version bumped to 2026-11-03).
- **Receipts:** one per party, itemised, adds up exactly to what was paid/received (3,000-order fuzz test); stored in `receipts`, visible under Wallet → Receipts, emailed via Resend (Brevo fallback) with retries from `deliver-notifications`. Email failure can never block a payout.
- Files: `supabase/migrations/20261103090000_service_charge_and_receipts.sql`, `src/shared/fees.ts` (+ mirror), `_shared/{emailProvider,receiptEmail,receipts}.ts`.
- **Not covered yet:** receipts for dispute-resolved and sourcing settlements (only the normal order settlement issues them).
- **Decision for you:** if you also want a buyer-side service fee (as DoorDash has), say so; it changes who pays and needs a policy decision.

## Step 4 — Phone or email sign-up, find a person by exact username or phone
- **Sign-up / sign-in:** choose phone (SMS code) or email. A phone sign-up's verified number *is* the username; an email sign-up picks one (3–20 letters, digits, underscore; reserved names like `admin` refused). Forgot-password works by SMS code for phone accounts. Settings → Profile lets email users (and existing users with none) choose or change a username (5 changes/day); phone usernames are fixed.
- **Finding people:** `find_party` returns ONE person only on an exact username or phone match, rate-limited (30/min), nothing for near-misses, phone shown masked. The old browsable seller list is gone ("Find a seller" is a search box); Propose deal, Create order and the sellers page use the same `PartyFinder`. `create-deal` accepts a `buyerId` and blocks deals with yourself.
- **Safety rules in the database:** usernames cannot be written directly (`profiles_guard`); only the verified sign-in phone is matched, never the editable profile phone, so nobody can pose as someone's number.
- **KYC for small amounts:** already designed in migration 0050 ("identity is needed for withdrawals and higher limits, not to sign up"): sign-up needs contact only; identity gates withdrawal, virtual-account numbers and the `high_value_transactions` capability. Not changed. Note: nothing yet enforces a value threshold for `high_value_transactions`; set the threshold before enabling it.
- Files: `supabase/migrations/20261103100000_usernames_and_find_party.sql`, `src/app/auth/*`, `src/lib/repositories/{parties,account}.ts`, `src/components/ui/PartyFinder.tsx`, `features/settings/AccountSections.tsx`.
- **Open risks from this step: all closed in Step 4b below.**
- **Needs setup:** SMS sign-in requires a Twilio (or other) SMS provider enabled in Supabase Auth; email sign-up needs SMTP (Resend/Brevo) for Auth emails.

## Step 4b — Closing the directory gaps
- **Seller rows are no longer browsable.** Migration `20261104100000_close_seller_directory.sql` replaces `seller_profiles_select_all` with a policy: you can read a seller only if it is you, you are an admin, or you are in a deal with them (buyer, transporter or deal agent on one of their orders, or a transporter offered one of their deliveries). Someone who just found a seller by exact username/phone reads the storefront card through `seller_card(id)` (one seller, rate-limited, no coordinates).
- **"Is this username free?" is gone.** There is no public check any more. A taken name at email sign-up is left unset (sign-up still succeeds) and the person is asked to pick another in Settings. `set_my_username` is limited to 5 tries a day.
- **The "pick people" popup no longer lists sellers in the area.** It shows only sellers you have settled an order with (`my_trading_partners`), plus a search box for anyone else by exact phone or username. Picking no one still sends the request to matching sellers nearby; the buyer never sees who they are.
- Test: `src/test/directory-privacy.test.ts`.

## Step 5 — Notifications, providers, retries, caching
- **Caching:** one shared query client (`lib/queryClient.ts`): data counts as fresh for 15 s, kept 10 min, network failures retried twice, refusals never retried, mutations never retried.
- **Service worker was never registered** (the helper existed but nothing called it, so the app was not installable and had no offline page). It is now registered from the root component, and also when the page has already finished loading.
- **Push notifications:** `push_subscriptions` table; `save_push_subscription` / `remove_push_subscription`; the service worker shows each alert and opens the right screen (same routing rule as the inbox, now shared as `shared/notificationTarget.ts`); Settings → Notifications has "Alerts on this device" plus a Push column. Devices the push service reports gone are forgotten automatically.
- **SMS (Twilio) and email alerts** are new channels in the same pipeline as WhatsApp/Telegram: one database trigger queues them, `deliver-notifications` sends them, through `_shared/deliveryChannels.ts`. SMS goes only to the phone verified at sign-in, email only to the verified sign-in email; both are off by default. Defaults: push on for every alert type (it only reaches a device that turned it on).
- **Idempotency:** `Idempotency-Key` header on create-order, create-deal, create-sourcing-request, deposit-funds and initiate-topup. A repeat with the same key returns the saved answer instead of doing it again; a repeat while the first is running gets 409; the same key with a different request gets 422; failed requests are forgotten so the same key can be retried. Withdrawals already had their own key. The forms send one key per click and renew it after success. Old keys are pruned after 48 h.
- **Migrations to apply, in order:** `20261104110000_channel_types_push_sms.sql`, `20261104110100_push_sms_email_delivery.sql`, `20261104120000_idempotency_keys.sql`.
- **Needs setup:** see PRODUCTION_KEYS.md section H (VAPID keys, Twilio sender).
- **Known limits:** push on iPhone works only after "Add to Home Screen". Rows in `notification_preferences` saved before this change have push off until the person turns it on. `initiate-topup` is protected on the server but nothing in the app calls `startTopUp` yet.
- Tests: `channels`, `push`, `query-retry`, `idempotency`.

## Step 6 — Mobile navigation, feel, and order tracking
- **Five-tab bar** (`app/nav.ts`, `MobileTabBar`, `CreateSheet`): Home far left, Create in the centre (opens a sheet of what you can start), Inbox, Profile far right. Settings live in the new Profile hub (`features/profile/ProfileHubPage.tsx`). Sourcers have no Create button (4 tabs).
- **Scroll** is kept per page; tapping the tab you are already on returns to the top.
- **Pull to refresh** (`lib/pullToRefresh.ts`, `PullIndicator`): only from the top of the page; refetches what is on screen.
- **Drafts** (`lib/draftStorage.ts`, `useDraft.ts`): new order, deal, request and sourcing forms save as you type, kept 7 days on this device, cleared on sign-out.
- **Idempotency for creating deals/requests**: `create_broadcast` is now wrapped (`20261105090000_create_broadcast_idempotent.sql`); a double tap or retry returns the first result. The original function is untouched underneath.
- **Order progress tracker** (`lib/orderProgress.ts`, `OrderProgress`): 7 steps with a per-role hint and banners for disputed/rejected/cancelled/refunded. Live transporter tracking already existed; only its colours moved to tokens.
- **Read ticks** (`20261105100000_message_receipts.sql`, `lib/ticks.ts`, `MessageTicks`): grey tick sent, two grey delivered, two green read. Delivered is set when the other person's app next opens; read when they view the conversation. Also publishes `messages` to realtime.
- **Next batch before the bottom** (`lib/useNextBatch.ts`): the Orders list shows 25 rows and adds the next 25 when the end is within 600px. This limits what is drawn; it does not yet page the server query.
- **Already present, left alone**: skeleton, empty, error and offline components.

**Limits to know**: ticks apply to in-app order/deal conversations, not dispute or sourcing chats. The two migrations must be applied on a branch first. Nothing here could be built or run against a database in my environment (no registry access); I only ran syntax checks and unit tests.

## Step 7 — Security checklist, checked against the code
Read from the code; nothing here was run against a live site. "Already right" means I found it in place and left it alone.

| Checklist item | Finding |
|---|---|
| Row-level security | Already right. Every table created in any migration has RLS enabled (checked by script, including Steps 3–6). |
| Open database / seller list | Closed in Step 4b: sellers are visible only to the owner, admins and deal partners; strangers get `seller_card` and exact search. |
| Public file storage | Already right. All storage buckets are private with size and file-type limits. |
| Login anyone can skip | Already right. Functions need the signed-in user's token and re-check it in code; the 12 that skip platform JWT check a signature, cron secret or service-role key inside the function. |
| Secret keys in the frontend | Already right. Only the public anon key and the public VAPID key reach the browser; the service-role key is read only in server files. No real keys found in the repo (only dummy test values). |
| Rate limiting | Already on the sensitive functions; added on `find_party` (Step 4). Idempotency keys (Step 5/6) stop double submits. |
| CORS | Already right: pinned by `ALLOWED_ORIGIN` once set (set it in production). `Idempotency-Key` is allowed. |
| Security headers | Already right (HSTS, nosniff, referrer, permissions, frame-ancestors). CSP is still report-only. |
| XSS / injection | No `dangerouslySetInnerHTML`, `innerHTML` or `eval`. Database access is through the Supabase client and parameterised SQL. |
| Webhook signatures | Already right. **Changed:** the Telegram secret is now compared in constant time. |
| Passwords | Handled by Supabase Auth (bcrypt); TES never sees them. |
| Tokens out of local storage | Partly. The Supabase session token lives in browser storage, as it does for any browser-only Supabase app; moving it to server cookies would need a sign-in redesign. Mitigated by no XSS sinks and the CSP. Drafts (Step 6) hold no secrets and are cleared on sign-out. |
| Logs | Already right: logs carry no payloads or secrets. |
| File uploads | Already right: type and size limits in the buckets and on the form. |
| Debug mode | No `console.log` in app or functions. |
| Dependencies | Not checked: no registry access here. Run `npm audit` (or `bun audit`) and update before launch. |
| Git history for leaked secrets | Not checked: the zip has no git history. Run a scanner such as `gitleaks` on the real repo; do not rewrite pushed history (AGENTS.md). |
| Load balancer | Not applicable: the hosts balance load already. Scale with caching (Step 5), connection pooling and read replicas. |

**Before launch (your actions):** set `ALLOWED_ORIGIN`; watch for CSP "[Report Only]" messages, then set `ENFORCE_CSP = true`; set provider secrets (`PRODUCTION_KEYS.md`); apply the migrations from Steps 3–6 on a Supabase branch and run the checks written in each file; run the dependency audit and secret scan above.

## Second request (5 Nov) — checked item by item
Already in place, left alone: demo data removed (guarded by `no-demo.test.ts`); seller exact coordinates private (Step 4b and the earlier audit); buyer broadcast with fastest-first claim, picking from people already traded with, and sourcers seeing requests; jury decisions binding only when every party accepted the adjudication terms (otherwise a recommendation); WhatsApp/Telegram bridge messages stored on the order and counted as in-app evidence (legal page wording); handover code; Paystack card, transfer, virtual account and mobile-money paths; automatic transporter payout; "Someone I know" own-transporter choice; free-text products with a broad catalogue.
**Changed:** the Back Office "Staff only" badge used hard-coded colours; it now uses the palette tokens.
**Could not do here:** update dependencies (the package registry is refused by this environment's network policy, HTTP 403); a screen-reader pass (needs a running browser and the real app: run axe DevTools and VoiceOver/NVDA on each screen).
**Needs your keys to work live:** voice/video calls (`DAILY_API_KEY`, `DAILY_DOMAIN`), Paystack live keys, VAPID and Twilio (see `supabase/PRODUCTION_KEYS.md`).

## Code audit and clean-up (5 Nov)
- **Measured:** 246 source files, 0 syntax errors, 0 unused imports, no TODO/FIXME, no `console.log`. The largest file is 452 lines.
- **Cleaned:** nine copies of the same loading placeholder are now `SkeletonRows` / `SkeletonCards` (`components/ui/Skeleton.tsx`); two identical order queries (`listForBuyer`, `listForSeller`) are now one `ordersRepository.listMine()`.
- **Left alone on purpose:** `integrations/supabase/{auth-middleware,client.server}.ts` and `routeTree.gen.ts` are generated by Lovable/TanStack and must not be hand-edited.
- **Recommended next, needs a real type-check:** about 26 `(row: any)` mappers in `lib/repositories/*` (mainly `admin.ts`) should use the generated `Database` row types. I did not change them without `tsc` available, because a wrong type would break the build.

## Security hardening (5 Nov, after Step 7)
Checked first: dispute records, jury votes and the settlement ledger were **already** append-only (dispute events hash-chained); sign-in rate limits and the bank-name match on withdrawals already existed. Only the real gaps were built.
- **Tamper-evident audit log** (`20261105110000_…`): the admin `audit_log` is now hash-chained and append-only; update, delete and truncate are blocked even for the service role on the audit, dispute, jury and settlement tables; `verify_audit_chain()` (admins) names the first altered row. A database owner could still drop a trigger, which the chain would expose. Note: the older `dispute_events` hash includes `created_at::text`, which depends on the session time zone; it is stable on Supabase (UTC) but worth fixing in a later migration.
- **Withdrawal safeguards** (`20261105120000_…`, `shared/withdrawalSafeguards.ts`): a 24-hour wait after a payout account is added or changed, a rolling 24-hour limit, and alerts to the owner when the account changes and when a withdrawal is requested. Existing accounts are not put into the wait by the migration.
- **Security alerts** (`20261105130000_…`, `securityEvents.ts`): bad webhook signatures (payment, payout, WhatsApp, Telegram), large withdrawals and unusual hourly payout volume are recorded in an append-only `security_events` table and, if `ALERT_WEBHOOK_URL` is set, sent to Slack or Discord (one message per type per 10 minutes). Failed sign-ins and Sentry need setup on your side (see `PRODUCTION_KEYS.md` section I).
- **Two-step sign-in** (Supabase TOTP; `shared/mfa.ts`, `features/security/*`): set up in Settings → Security. Admin dispute decisions require it; withdrawals require it for anyone who has set it up (compulsory for all with `MFA_WITHDRAWAL_POLICY=all`); the wallet asks for the code and retries; the back office is behind a code screen. **Closed on 6 Nov:** see "Admin actions need the second step in the database" below.
- **Row-level security tests:** `rls-coverage.test.ts` (runs anywhere) fails if any new table lacks RLS; `rls.integration.test.ts` signs in as two users on a real branch and checks A cannot read B's orders, wallet, payout accounts, notifications or messages (skipped until configured).

## Product: server-side paging for orders (6 Nov)
The Orders list now fetches 50 orders at a time from the server (`ordersRepository.listPage`, keyset on created_at + id in `lib/pageCursor.ts`) and asks for the next 50 when the end is within 600px (`lib/useEndOfList.ts`). A search or filter has to see every order, so while one is active the remaining pages are fetched automatically. Indexes: `20261106090000_orders_paging_indexes.sql`. This replaces the earlier draw-only batching.
**Known limit:** Home, Shipments and Analytics still read the whole list in one request (`listMine`), which the API cuts off at its row limit (1,000 by default). That is fine for most accounts; a very busy seller should get counts from a database view instead. This is the natural next change if you expect accounts with more than a thousand orders.

## Product: ticks in dispute and sourcing chats, and the offline send queue (6 Nov)
- **"Seen by" on dispute statements** (`20261106100000_dispute_entry_reads.sql`) and **sourcing messages** (`20261106110000_sourcing_message_reads.sql`). Both records are append-only (they are evidence), so a read is a separate insert-only row that only the reader can add. Authors see "Not seen yet" or "Seen by Ada" with the same grey/green ticks as chat. Order and deal chats already had ticks (Step 6). Sourcing messages refresh every 6 seconds, so a tick can lag that long.
- **Retry queue for chat messages** (`lib/outboxRules.ts`, `outbox.ts`, `useOutbox.ts`): a message written with no signal waits on the device, shows "Waiting to send" with a Cancel link, and goes when the connection returns (also on tab focus and every 15 seconds, back-off up to 5 minutes, dropped with a notice after a day or 8 tries or if the server refuses it). Order is kept per conversation. Both message functions are now idempotent, so a retry after an unclear failure cannot post twice. **Messages only, on purpose:** payments, withdrawals and orders are never queued, because a stale "pay" must not fire hours later. Drafts of forms were already saved (Step 6).

## Product: receipts for dispute and sourcing settlements (6 Nov)
Every way money leaves escrow now produces itemised receipts, not only a normal order completing.
- **Disputes on orders** (`resolve-dispute`, `execute-dispute-task`): buyer, seller and any agent get a receipt for their share of the ruling.
- **Sourcing** (`confirm-sourcing-receipt`, `resolve-sourcing-dispute`, `execute-dispute-task`, `sourcing-progress`): the client and the sourcer get receipts for a completed deal, a dispute ruling or a refund after a failed purchase.
- Rules live in `shared/fees.ts` (`buildDisputeReceipts`, `buildSourcingReceipts`, `buildSourcingRefundReceipts`), mirrored in `_shared`. The payer's total is "Net cost to you" when a refund line exists; the payee's total is what they receive. `receiptAddsUp` checks every receipt before it is stored.
- **Migration** `20261106120000_receipts_for_disputes_and_sourcing.sql`: a receipt belongs to exactly one of an order or a sourcing request; roles gain `client` and `sourcer`; existing receipts are untouched. Apply on a branch first.
- Receipts never block a settlement: issuing is wrapped so a failure is logged and the money step still completes.
- Tests: `receipt-outcomes.test.ts` (amounts), `receipt-wiring.test.ts` (each settlement site calls its issuer, migration shape).
**Known limit:** the dispute allocation applies commission even when the first-deal waiver applied, which matches the ledger today.

## Decision needed: buyer-side fee
Today only the seller pays the 3.55% (taken from the payout); buyers pay nothing extra, and the first deal is free. Options: (1) keep it as is, which is simplest and best for buyer conversion; (2) split it, for example 2% seller and 1.55% buyer, which is common on marketplaces but shows buyers a higher total; (3) add a small flat buyer protection fee on larger orders. This changes what customers pay, so it is your call; nothing was changed.

## Backups runbook (ops, to do in the Supabase dashboard)
1. Project Settings → Database → Backups: enable Point in Time Recovery (needs a paid plan with the PITR add-on) and set retention (7 days minimum).
2. Do one test restore: restore to a new project (or a branch) at a time from the last day, then run `select count(*) from orders, wallets, ledger_entries;` and `select * from verify_audit_chain();` on the copy and compare with live.
3. Record the date, how long the restore took and who did it. Repeat every quarter. Edge function secrets are not in backups; keep `PRODUCTION_KEYS.md` values in your password manager.

## Security: admin actions in the database, and failed-sign-in alerts (6 Nov)
- **Admin actions need the second step in the database** (`20261106130000_admin_actions_need_second_step.sql`). `caller_is_platform_admin()`, `assert_platform_admin()`, `staff_has_role()`, `staff_has_any_role()`, `verify_audit_chain()` and nine policies (fee, commission and dispatch settings, audit trail, category versions, security events, dispute thread, dispute photos) now require a session with `aal2`. So an administrator on a password-only session can no longer reach any back-office action by calling the database directly. Ordinary users are unaffected. The app asks a new `caller_is_platform_admin_identity()` ("is this an admin, whatever the session") so the code screen still appears. Edge Functions (service role) are unaffected and keep their own `requireMfa` checks. `admin-second-step.test.ts` checks the last definition of each gate. **Note:** an admin who has not set up two-step sign-in is locked out of back-office writes until they do (the gate screen walks them through it); `app.admin_mfa = 'off'` is the owner's emergency switch.
- **Failed-sign-in alerts** (`20261106140000_failed_sign_in_alerts.sql`, `check-failed-sign-ins`): a Supabase Auth hook stores wrong passwords for real accounts; a 5-minute job raises one `repeated_failed_sign_ins` event per burst (5 in 10 minutes) into the same alert channel. Needs the hook switched on in the dashboard (steps in `PRODUCTION_KEYS.md`).
- **Sentry:** unchanged; the SDK still needs the package registry, which is blocked here. Steps are in `PRODUCTION_KEYS.md`.

## Onboarding: a chat-style "Get set up" guide (6 Nov)
**Decision.** The reference video (a conversational onboarding: one question at a time, tap-to-answer chips, a pinned summary you can edit, "does this look right?", then an instant first result) is a good fit for TES, especially on phones. Its live AI agent is not: for an app that handles money and identity, a scripted flow is cheaper, faster on weak networks, and cannot give a wrong answer. So the pattern is used and the AI is not.
- **What it asks** (only what sign-up did not already collect): other roles to add, how to be alerted (this device, WhatsApp, Telegram), a bank account for sellers, transporters and sourcers, and two-step sign-in. Buyers are not asked for a bank account. Anything already set up is read from real data and skipped; a skipped question is not repeated unless reopened.
- **How it ends:** a summary where every row can be changed, "Looks good", then a first step by role (buyer: request what you need; seller: propose a deal, with "your first deal has no TES service charge"; transporter: propose a deal; sourcer: nearby requests).
- **When it appears:** by itself once, for an account less than 3 days old, when they first land on Home (never on a deep link). Anyone can open it later from Profile → Set-up guide or the Ctrl+K menu, at `/{role}/welcome`. "Skip for now" is always there.
- **Safety:** it uses only existing, server-checked actions (add a role, turn on device alerts, start a chat-app connection) and links to the existing wallet and security screens. It writes nothing to the database itself. It remembers only which questions were answered, per account, on this device.
- Code: `lib/onboarding.ts` (pure rules), `features/onboarding/{OnboardingPage,useOnboarding}`. Tests: `onboarding.test.ts` (21), `onboarding-wiring.test.ts` (6).
- Not verified: it has not been run in a browser (no build is possible here), so check it on a phone, in particular the chip spacing and the scroll-to-latest behaviour.

## Money protection: daily money check and withdrawal levels (7 Nov)
**Daily money check** (`20261106150000_ledger_reconciliation.sql`, `reconcile-ledger`, Finance page → "Daily money check"). Each night it records one result per currency:
- *Exact, no tolerance* (critical): every transfer's debits equal its credits; no wallet or escrow account is below zero.
- *Exact* (warning): an order or sourcing request that has finished holds nothing in escrow.
- *With a tolerance*: what the ledger says TES holds, against the payment provider's balance. They will not match to the kobo in real life (provider fees, money in transit), so a difference up to ₦50,000 is normal, ₦50,000 to ₦500,000 is a warning, more is critical, and a difference that moves by ₦20,000 or more between nights is flagged. Tune with `RECON_TOLERANCE_MINOR`, `RECON_CRITICAL_MULTIPLE`, `RECON_GROWTH_MINOR`. If the provider cannot be reached, the integrity checks still run and the provider comparison is skipped, never guessed.
- Results are append-only, readable only by platform admins and finance staff (on a two-step session). Alerts use the existing channel (`ledger_mismatch` critical, `ledger_attention` warning). It never moves or corrects money. Schedule: line added to `DEPLOY_AND_UNBLOCK.md`. Rules: `shared/reconciliation.ts`, tests `reconciliation.test.ts`.
- **Check on a branch first:** the integrity query reads `financial_ledger` and the order and sourcing statuses; run `select * from ledger_integrity_snapshot();` on real-looking data and confirm it reports 0 and 0 before relying on the alerts.

**Withdrawal levels** (`20261106160000_withdrawal_tier_facts.sql`, `shared/withdrawalTiers.ts`, `_shared/withdrawalLevel.ts`, `my-withdrawal-level`, wallet card). Identity and payout verification were already required to withdraw. Now the 24-hour limit also depends on how well TES knows the account:
- Starter ₦500,000: verified but new or with little history. Standard ₦2,000,000: at least 14 days old AND 2 settled trades (each at least ₦2,000) with different people. Enhanced ₦5,000,000 (the old flat limit): business or AML verification completed.
- `WITHDRAWAL_DAILY_LIMIT_MINOR` stays the platform-wide ceiling. Override the ladder with `WITHDRAWAL_LIMIT_STARTER_MINOR`, `_STANDARD_MINOR`, `_ENHANCED_MINOR`, `WITHDRAWAL_STANDARD_MIN_DAYS`, `WITHDRAWAL_STANDARD_MIN_TRADES`. A higher level is never allowed below the one under it. If the facts cannot be read, the account is treated as Starter.
- A refused withdrawal says why and what would raise the level. The wallet shows the level, what is left today and how to move up; the card and the withdrawal use the same calculation.
- **These numbers are my starting points, not regulatory figures.** Set them with your compliance adviser and payment-licence terms. A deployment that wants no change for existing users can set the Starter and Standard limits equal to the Enhanced one.
- Known limit: a trade counts once per other person, but two colluding accounts could still make two small real trades with two other accounts; the 3.55% charge and the minimum trade size make that costly, and the daily limit still bounds the loss.

## Colour palette review and redesign (7 Nov)
**Finding.** The old palette passed contrast, but it was the stock Tailwind set (green-700 and green-400 on zinc greys, with a near-black rail), and the brand green was also the success green, so an action button and a "paid" badge looked alike. Form-field borders were about 1.5:1, below the 3:1 that WCAG 1.4.11 asks for.
**New palette** (all in `src/styles.css`; components already used tokens only, so nothing else needed restyling):
- *Ink-navy* `#1F3B73` for actions and the rail (`#101830`); soft blue `#86A9E6` for actions in dark mode. A custom shade, not a framework default.
- *Warm paper* canvas `#F4F2ED` with white cards and blue-black ink `#151822`, body text `#4B5163` (7:1 on paper and cards).
- *Gold* `#E6B24A` used only as a marker: the escrow block in the logo and the active item on the rail (deeper `#B7791F` where it sits on a pale tile).
- *Status colours kept separate from the brand*: green `#17663F` (success, money in, read ticks), amber `#8F4A00`, red `#B3261E`.
- New `--color-border-strong` for form fields (3:1 on both surfaces) while dividers stay light; focused fields show the navy edge.
- Dark mode is derived, not inverted (blue-black surfaces, not pure black).
- Updated to match: logo and favicon files, app icons, PWA theme colour, offline and error pages, receipt and notification emails.
- `palette.test.ts` reads the real tokens and checks 54 contrast pairs in both themes, plus that the brand colour is never a status colour. A before/after preview sheet is in the delivery.
- **Not verified in a browser** (no build possible here). Check the rail, buttons, badges and a form on a phone in both light and dark mode.
- The dark-mode logo uses a deeper gold block on the pale tile; this and any brand colour decision are easy to change in one place.
