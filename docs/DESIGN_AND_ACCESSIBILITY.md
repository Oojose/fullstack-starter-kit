# Design system and accessibility notes

## Direction
An Apple-inspired, calm marketplace workspace: white and soft system-grey surfaces, near-black typography, system-first typography, one accessible blue action colour, quiet separators, restrained depth and semantic status colours. The signed-in workspace uses a light navigation rail; the public order-journey illustration and staff-only surfaces may use dark contrast where it improves focus. Dark appearance follows the device preference. This is an original TES interface, not an imitation of Apple's product UI.
No stock photos, no invented numbers, no testimonials, no logos of companies that don't use TES.

## Tokens (`src/styles.css`)
Light / dark semantic tokens. System font stack prioritises SF Pro where available, then platform-native system fonts. Light surfaces use white, #F5F5F7 and near-black; the light action blue is #0066CC. Dark surfaces use system black/charcoal and a brighter accessible blue with dark foreground text on filled buttons. Status colours remain semantically separate from the brand. Money uses tabular figures. Cards use 16–18px radii; controls use 12px radii and shared buttons use pill geometry. Touch controls retain at least 44px height. Contrast values should be revalidated as tokens or component colours evolve; automated and browser-based accessibility checks remain release gates.

## Screens
| Screen | What was done |
|---|---|
| Landing `/` (signed out) | New: hero, escrow illustration (labelled example), how an order works, principles ("TES doesn't sell anything", "Keep it in TES"), roles, FAQ, legal footer |
| Sign in / Sign up / Forgot / Reset | Split layout; identifier-first sign-in; stepped sign-up (account type → details → confirm email); strength meter; required consent box that states the escrow, no-refund and in-app-evidence rules; consent version and time stored with the account |
| Policies `/terms /privacy /cookies /funds-policy` | New, with contents list, version and date, mobile-safe tables. `/refund-policy` redirects to the funds policy. Marked as draft until `LEGAL.reviewed = true` |
| App shell | System-aware light/dark surfaces, grouped role navigation, compact top bar, legal links and mobile bottom bar with safe-area insets; no back-office shortcut in customer navigation |
| Wallet | Bank-transfer-only deposits; virtual account card with honest pending/failed states; withdrawal review step and live status |
| Orders, deals, disputes, sourcing, communication | "Keep everything in TES" notice at each point of agreement; labelled message boxes with length limits |
| Seller / transporter profiles | Removed never-computed numbers (a "Trust score 0/100" and "On-time rate 0%" on every seller; a default "5.0★" on brand-new transporters) |
| Settings | Sourcers now have Settings (they had none, so no access to privacy requests) |
| Back office | Separate lazy-loaded route, staff-only label, role-filtered navigation, database-backed identity checks and verified second-step gate; no customer-facing navigation entry |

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


## Redesign, slice 4 — Apple-inspired visual foundation (in progress)
- Replaced the warm-paper/navy brand palette with a system-neutral surface palette, near-black type and an accessible blue primary action. Light and dark mode use the same semantic token names.
- Preserved the dark public hero and dark staff/navigation token family while moving the signed-in role rail to a light surface; this avoids inverting the public journey illustration or staff-only views.
- Updated the shared page header, card, button and mobile navigation primitives. These shared primitives propagate consistent visual behaviour across role-specific routes without changing route definitions, permissions, queries or payment logic.
- Uses a system-first font stack that selects SF Pro on Apple platforms and native system typography elsewhere.
- This slice is not yet complete: role-specific page review, browser rendering, responsive review, contrast automation, full test/type/lint/build checks, and Vercel preview/production verification remain outstanding.


## Redesign, slice 5 — application-wide shared component migration
- Removed the external Inter web-font dependency from the application shell; the interface now uses the native system font stack defined by the design tokens, reducing third-party font requests and respecting platform typography.
- Updated browser theme chrome to the neutral light canvas.
- Refined semantic status pills, empty states, error feedback, URL-backed tabs, toast surfaces and order-progress affordances.
- These changes are presentation-only. Existing URL tab state, keyboard navigation, status meanings, retry handlers, and order progression calculations remain unchanged.
- All route families inherit the shared visual foundation; role-specific pages still require a visual sweep and device/browser acceptance review.


## Redesign, slice 6 — operations and trust workspaces
- Brought the staff-only back-office navigation onto the same light neutral system surface, retaining its explicit staff-only warning, allowed-tab filtering, standalone entry behaviour and MFA gate.
- Aligned trust/support page headers and tabs with the shared page hierarchy and navigation states.
- The public hero remains intentionally high-contrast and dark; the application, profile, buyer, seller, transporter, sourcing, support and admin workflows inherit the common neutral tokens and shared component primitives.
- No admin permissions, staff role mapping, MFA gates, dispute decisions, or financial operations were changed.


## Review log — 18 December 2026
- Reviewed the supplied mobile screenshots across public sign-up, buyer, seller, transporter, sourcer, inbox, profile, settings, trust and security screens.
- Removed the customer-workspace Admin console shortcut; the direct back-office route remains protected by identity, staff-duty and MFA checks.
- Replaced indefinite settings loading fallbacks with skeletons and retryable errors; privacy actions remain disabled until existing requests can be checked.
- Removed duplicate sourcing and seller actions and deployment-specific channel copy.
- The screenshots cover mobile dark appearance only. Desktop layouts, light appearance, and the authenticated back-office pages after the second-step challenge still require visual acceptance. Legal-policy draft notices remain visible until the policy owner completes legal review.
