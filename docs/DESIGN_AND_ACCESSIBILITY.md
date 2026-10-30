# Design system and accessibility notes

## Direction
An operations workspace: dense, calm, data-first (Palantir Blueprint / Foundry), with Google's plain language and generous touch targets, Apple-style restraint, Vercel/Cloudflare-style clarity on the public pages. One action blue, neutral cool greys, semantic status colours, a dark navigation rail, a dark theme that follows the device.
No stock photos, no invented numbers, no testimonials, no logos of companies that don't use TES.

## Tokens (`src/styles.css`)
Light / dark. Text pairs are **computed** WCAG 2.2 AA (≥ 4.5:1) in both themes, including the action blue as link text on page, card and notice backgrounds. (The first palette failed this on three pairs; corrected.) Type: Inter, 14px body, scale 12 / 14 / 16 / 24, tabular figures for money. Radii 3px controls / 4px cards. Controls 44px on touch, 36px from `sm` up.

## Screens
| Screen | What was done |
|---|---|
| Landing `/` (signed out) | New: hero, escrow illustration (labelled example), how an order works, principles ("TES doesn't sell anything", "Keep it in TES"), roles, FAQ, legal footer |
| Sign in / Sign up / Forgot / Reset | Split layout; identifier-first sign-in; stepped sign-up (account type → details → confirm email); strength meter; required consent box that states the escrow, no-refund and in-app-evidence rules; consent version and time stored with the account |
| Policies `/terms /privacy /cookies /funds-policy` | New, with contents list, version and date, mobile-safe tables. `/refund-policy` redirects to the funds policy. Marked as draft until `LEGAL.reviewed = true` |
| App shell | Dark rail, active-item accent, compact top bar, legal links, mobile bottom bar with safe-area insets |
| Wallet | Bank-transfer-only deposits; virtual account card with honest pending/failed states; withdrawal review step and live status |
| Orders, deals, disputes, sourcing, communication | "Keep everything in TES" notice at each point of agreement; labelled message boxes with length limits |
| Seller / transporter profiles | Removed never-computed numbers (a "Trust score 0/100" and "On-time rate 0%" on every seller; a default "5.0★" on brand-new transporters) |
| Settings | Sourcers now have Settings (they had none, so no access to privacy requests) |
| Back office | Separate lazy chunk, dark staff header, "Staff only" tag; hidden from everyone else |

## Accessibility checks that were run
* Contrast: calculated for every token pair, both themes.
* Images: none without `alt`. Icon-only buttons: none without a label. Colour-only status: badges carry text.
* Forms: every field has a label; autocomplete attributes set (`username`, `current-password`, `new-password`, `email`, `name`); errors are announced (`role="alert"`) and tied with `aria-describedby`.
* Keyboard: skip link on public and app shells; visible 2px focus ring on every control; `prefers-reduced-motion` honoured; dialogs and the radio-card group use correct roles.
* Not done: a screen-reader pass, a real-browser zoom/reflow test at 320px and 400%, and automated axe runs — none are possible without a running browser. Please run axe DevTools on each screen.

## Content that depends on your decision (policy owner)
* Company/operator name and a contact route on the legal pages (currently "Help inside TES").
* Whether messages relayed through TES's own WhatsApp/Telegram bridge count as in-app evidence (the wording says only *direct* off-platform messages don't).
* How TES and delivery fees are treated when funds are returned after a dispute (the funds policy is deliberately silent).
* Retention periods (stated qualitatively, no numbers), and the governing law line.

## Redesign, slice 1 — navigation and merged screens (30 Oct 2026)
| Before | After |
|---|---|
| Buyer menu: 13 flat items (Payments, Wallet and Financing separate; Financing was an empty "not available" page) | 11 items in 5 labelled groups (Work, Money, Messages, Trust & safety, Account); Wallet has tabs *Balance & payouts* and *Order payments* |
| Seller: Requests, Orders, Shipments (three lists over the same orders) + Payments + Wallet | One **Orders** page with tabs *New requests* (with a count), *All orders*, *Out for delivery*; one Wallet |
| Transporter: Buyers (identical screen to Deals), Notifications (identical to Settings → Notifications) | Both removed; old URLs redirect |
| Mobile bar: 4 tabs + More | Home, work screen, Wallet, Inbox + More (every role) |
Old URLs (`/buyer/payments`, `/seller/requests`, `/seller/shipments`, `/transporter/buyers`, `/transporter/notifications`, `/buyer/financing`) redirect, so bookmarks and notification links keep working. Each screen still has exactly one `h1` (hub pages hide the embedded page's own heading). Tabs follow the WAI-ARIA pattern (arrow keys, Home/End, roving tabindex, URL-backed `?tab=`). Sidebar groups are `role=group` with a visible label. Tests: `src/test/nav.test.ts`. **Not done:** viewing any of this in a browser; per-screen layout polish for Home pages, Inbox and Orders detail is the next slice.

## Redesign, slice 2 — Home screens and "who needs to act" (30 Oct 2026)
- **One rule for "needs you".** `features/home/nextStep.ts` says, for every order status and for each of buyer, seller and transporter, whether this person is holding it up and what to do. Home, the Orders filters and each order row use it, so the three can no longer disagree. (Before, the buyer's Home counted a request the *seller* had not yet accepted as "waiting on you", and missed the case where the buyer must pay.)
- **Home = start, act, glance.** Quick actions (New order / Propose a deal / Request a Sourcer, as real links) → "Needs you" list with the exact next step → three honest numbers, each with a line saying what it counts. Removed: a copy of the inbox on Home, the same orders counted four different ways, "Recent orders" (lives on Orders), and "Orders in flight / Committed spend" which included finished orders.
- **Transporter Home now leads with deliveries** (new offers, jobs needing a handover); brokered deals are secondary.
- **Orders list:** filters renamed *Needs you / Waiting on others / Closed*; each row says what happens next; table has a caption and column scopes for screen readers.
- Tests: `src/test/nextStep.test.ts`. Not done: browser review of spacing and wording.

## Redesign, slice 3 — Inbox (30 Oct 2026)
- **Every notification now goes somewhere.** Order and deal notifications already linked; sourcing quotes, disputes, verification, wallet and account items carried no id and tapped to nothing. `features/inbox/target.ts` routes them to the matching screen for the person's role, and the "View →" cue only shows when there is a real destination.
- **Grouped by day** (Today / Yesterday / This week / Earlier) with a visible time on each item.
- **Screen readers:** the old button label replaced the content with just the title (the message body and type were never read). Now the full item is read, with "Unread." prefixed, and the unread count is announced politely. Read items no longer use 70% opacity (it failed contrast); unread are bold with a primary border instead.
- Tests: `src/test/inbox.test.ts`. Not done: the Messages side of Inbox (conversations with counterparties, calls) — that belongs to the communication work (item 5).
