# Status: what works, what was verified, what is not built

Read this first. It separates what was run and checked from what was written but not run, and from what does not exist.

## Verified in this build
| Check | Result |
|---|---|
| Database: all 52 migrations applied to a scratch PostgreSQL 16 (with a small Supabase stand-in), then 14 SQL test files | **410 assertions pass** (support, disputes, jury, countries/FX, verification, deposits, logistics, plus the earlier ledger, settlement, RLS and privilege tests) |
| Unit tests (`bun test tests/unit`) | **311 pass**, 0 fail (35 are new: dispute workflow, jury tally and eligibility, exact FX math, country rules, route deviation, verification policy) |
| New non-UI TypeScript (rules, demo twin, repositories) checked with `tsc --strict` | no errors outside missing-package noise |
| New and changed `.tsx`/Edge Function files | parse cleanly with esbuild. Type errors that need React or Supabase typings are **not** checked |
| Cross-check of money rules | the exact FX conversion in TypeScript and in SQL give the same result to the minor unit (same worked example in both test suites) |

## Not verified
The build environment could not reach the npm registry. So `npm install`, `vite build`, `eslint`, `vitest`, Playwright and the Deno runtime were **not run**, and **no screen was opened in a browser**. Expect to fix small type or layout issues the first time you run `npm run build`. Do that, plus `npx playwright test`, before any release.

The SQL tests run against a Supabase stand-in, not a real project. Run `supabase test db` on a real project. Storage policies, Realtime publication and `pg_cron` are exercised only there.

No Edge Function was executed (no Deno). No provider (payments, payouts, identity, messaging, calls, geocoding) was called, sandbox or live.

## Feature matrix
States: **Built** = implemented and covered by the checks above where stated. **Built, not run** = written, syntax-checked, never executed. **Needs configuration** = works only once you provide credentials or a decision. **Partial** = some of it exists. **Not built**.

### Support center
| Item | State |
|---|---|
| Any signed-in user can open a request in 12 categories; priority and response target by category | Built, database-tested |
| Staff replies, internal notes the user can never see, status workflow, assignment, escalation, reopen, SLA metrics | Built, database-tested |
| User screens (list, new request, conversation) and back-office desk (6 queue views, ticket pane, metrics) | Built, not browser-tested |
| Attachments on tickets | Partial. Stored as references on the record; no upload widget in the ticket form |

### Disputes (8-stage workflow)
| Item | State |
|---|---|
| Open with category, description, requested outcome, evidence; all parties are attached to the case | Built, database-tested |
| Buyer's dispute freezes the order and opens the case in one step (rejected if the case cannot be recorded) | Built, not run (Edge Function) |
| Other parties report without freezing anything; mediator applies the hold deliberately | Built, not run (hold is an Edge Function) |
| Mediator assignment, information requests with deadlines, evidence bundle | Built, database-tested |
| Read-only chat review (logged, needs a purpose) and mediator-controlled temporary chat restriction with reason, notification, unlock | Built, database-tested |
| Versioned resolution proposal, frozen after publication; each required party answers the same version; silence is never consent; one rejection escalates with no money moving | Built, database-tested; mirrored in `src/lib/rules` and unit-tested |
| Execution only through approval tasks (second approver above a threshold, appeal window, separation of duties); no direct balance edits | Built, database-tested; ledger posting in `execute-dispute-task` is Built, not run |
| Tamper-evident case history (hash chain) with a verify function | Built, database-tested |
| User screens: case list, report-a-problem, case page with proposal accept/reject | Built, not browser-tested |
| Back office: 6 queue views, case workspace with proposal editor, chat pause, tasks, escalate, history | Built, not browser-tested |
| Sourcing disputes use the same engine; settlement of sourcing escrow in `execute-dispute-task` | Built, not run |
| The older one-step admin resolver | Kept, labelled "legacy" |

### Community jury and external adjudication
| Item | State |
|---|---|
| Opt-in, confidentiality, eligibility and conflict rules (party, staff, linked phone, account age, history, workload), anti-Sybil basics | Built, database-tested |
| Verifiable random selection (seed committed before the draw, revealed with the decision), recusal and replacement | Built, database-tested |
| Secret ballots, quorum, threshold, tie handling (ties are never broken by chance), binding only where every party accepted the terms | Built, database-tested |
| Appeals (one, limited grounds), execution held during the appeal window | Built, database-tested |
| No outcome-dependent rewards | Enforced by design: nothing a juror receives depends on the vote |
| Juror screens (opt-in, invitations, case file, vote, panel discussion) and coordinator screen | Built, not browser-tested. **Demo mode cannot form a panel** (needs real eligible members) |
| External specialist review with consent from all parties, time-limited scoped access | Database functions built and tested. **No screen** for requesting, consenting or approving it yet |
| Adjudication terms | A **draft v1 that has not been reviewed by a lawyer**. Do not rely on it until it has been |

### Verification (KYC / KYB / AML)
| Item | State |
|---|---|
| Separate concepts: account, contact, identity, business, AML screening, role credentials, payout account; capabilities computed from them per country and role | Built, database-tested |
| Per-country policies in a table (Nigeria seeded for the four roles, individual and business) | Built |
| Documents with expiry, 30-day reminders, automatic expiry that removes the capability | Built, database-tested |
| Provider results enter only through a signature-checked, replay-safe server function; spoofed and replayed events are recorded and ignored | Built, database-tested; the HTTP callback is Built, not run |
| Raw ID numbers, BVN/NIN and biometrics are refused by the database even from the provider path | Built, database-tested |
| Reviewer tools: minimal-field queue, logged case access, one-minute document links, no self-review, AML only passable by the screening provider, identity by hand only after the provider asked | Built, database-tested; document-link function Built, not run |
| An actual identity provider | **Needs configuration and an adapter.** The callback accepts a neutral envelope; a thin adapter for your chosen provider is **not included** (see `docs/PROVIDERS.md`) |
| Withdrawals blocked until identity and payout are verified | Built (database capability check, enforced in `request-withdrawal`) |
| Liveness / biometric matching | Not built. Delegated to the provider, never stored by TES |

### Wallet and deposits
| Item | State |
|---|---|
| Ledger-backed credit only from a provider-verified deposit; idempotent per provider reference; large, odd-currency or over-limit deposits held for a finance operator, who cannot release their own | Built, database-tested |
| Webhook plus independent server-side verification before crediting | Built, not run |
| Wallet summary: available, reserved, pending, deposits and withdrawals in motion, funds tied up in disputes, withdrawal readiness | Built, database-tested |
| Reconciliation report (deposits vs ledger) | Built, database-tested |
| Dedicated virtual accounts | **Code written, not run.** `create-virtual-account` (consent, identity gate, Paystack customer + validation + account), event handling in `payment-webhook`, deposit matching on Paystack's verified record, `reconcile-deposits`. Needs Paystack approval, secrets, deployment and the test matrix in `supabase/PAYSTACK_GO_LIVE.md`. Unit-tested logic only (no Paystack account used) |
| Provider-hosted card checkout | Existing top-up flow, now **off by default** (`CARD_TOPUPS_ENABLED`) and not shown in the customer UI. Never run against a provider |
| Crypto | Not built. Listed as a disabled method with no provider |
| Withdrawals | Existing flow, now gated by verification. Never run against a provider |

### Countries, currencies, FX
| Item | State |
|---|---|
| Country configuration (phone rules, address fields, currency, time zone, language, features, retention) | Built. Nigeria is on; Ghana, Kenya, South Africa, UK, Germany, France, US exist but are **off** |
| Payment methods per country, all off until a note-audited admin switch | Built, database-tested |
| FX with exact decimal math, rate source and timestamp, fee, immutable snapshot; refuses to guess when no rate exists | Built, database- and unit-tested. **There is no automatic rate feed**: an administrator records rates |
| App-wide multi-currency UI and full translations | **Partial.** Money uses the order's currency and country phone/address rules are in code and database, but there is no translation framework and no language switcher |

### Logistics and tracking
| Item | State |
|---|---|
| Shipment record, status steps, location points only from the transporter's own device, accuracy/time/rate limits | Built, database-tested |
| Route-deviation alert after consecutive off-route points (no alert on one noisy fix); stale-update alert; bounded retention | Built, database- and unit-tested |
| Buyer sees the live position while active; seller sees progress only; strangers see nothing; staff see a trail only with a stated purpose, logged | Built, database-tested |
| Honest empty states ("no location shared yet"); nothing is invented | Built |
| Map | **A simple position plot, not a street map.** A tile map needs a provider |
| Planned route | Optional route can be stored; **nothing fetches one from a routing provider.** Without it the app uses the straight line between pickup and destination, which gives false alarms on winding routes and should be tuned |
| Background location when the app is closed | Not built (browser limits). Sharing works while the page is open |
| Scheduled jobs for stale alerts and retention | **You must schedule them** (below) |

### Other
| Item | State |
|---|---|
| Role-based staff permissions (7 staff roles), granted only by a platform admin, never to oneself; sensitive-access log | Built, database-tested |
| Flexible N-party transactions | **Partial.** A generic "who takes part" function covers orders, sourcing, deals and deliveries for disputes and tickets. The transaction/contract engine itself was not rebuilt |
| Chat | Dispute-time restriction is built and tested. Other chat improvements (receipts, search, attachments) were **not** done. Telegram and WhatsApp remain disabled |
| Row-level security on every new table, append-only tables for events, FX, shipments events and verification events | Built, database-tested |
| PWA: manifest (user and back office), icons, offline page, service worker that caches only public build assets, offline banner, cache cleared on sign-out | Built, not browser-tested. No push notifications |
| Red/black/white design tokens, original logo set, favicon, app icons | Built; see `docs/DESIGN.md` |
| Tests for i18n | Not applicable yet: there is no i18n layer |

## Known limitations and things to decide
- The deviation corridor is a straight line unless a route is stored.
- `execute-dispute-task` handles order and sourcing disputes; other subject types fail the task with a clear message rather than guessing.
- Demo mode keeps its own local store for the new features. It shows how screens behave but is not evidence that production works.
- Jury and external-review flows have thin screens; operators may prefer to extend them.
- Standalone `admin.html` is meant for production mode (sign-in required).
- Scheduled jobs are required, see `supabase/README.md`.

## Demo data removed (30 Oct 2026, item 1)
The in-browser demo store is gone: every screen and repository now reads and writes Supabase only.
- **Removed from the app:** the `isProductionMode` branches in all 24 repositories and the screens; the persona picker (`RolePicker`) and demo identity; demo top-up and "Demo: verify" buttons on the Wallet; the demo buyer dropdown in Propose a deal; the demo-only Security placeholder; the local gazetteer fallback for addresses; the `VITE_APP_MODE` switch.
- **Deleted by `scripts/remove-demo-store.sh`** (run once after copying `src/` over the codebase): `lib/mock-db.ts` (1,092 lines), `mock-data.ts`, `trustDemo.ts`, `demo-gazetteer.ts`, `lib/demo/`, `app/RolePicker.tsx`, `lib/app-mode.ts`.
- **Kept on purpose:** the pure rule modules in `src/shared` (fees, ledger, settlement, state machines) — the Edge Functions use them; reference data seeded in migrations (markets, categories, fee rules, countries) that admins can edit.
- **Record types** that lived inside the demo store moved to `src/types/records.ts`.
- **Guard:** `src/test/no-demo.test.ts` fails if any source file mentions the demo store again.
- **Behaviour changes to expect:** with no demo fallback, a missing Supabase URL/key now shows an error state instead of fake content; the header name comes from your profile (`display_name`).
- **Verified here:** the improved `src/` overlaid on the full codebase, with the script run, has no references to removed modules and no undefined or unused names (type-scan only, since packages could not be installed). **Not verified:** `bun run build`, the full test suite, or any screen in a browser.

## Roles and broadcast orders (30 Oct 2026, item 2)
See `docs/ROLES_AND_BROADCASTS.md`. New: `profile_roles` + switch/add role; `order_broadcasts`/`broadcast_recipients`; first-accept-wins claim; buyer composer with people popup; Nearby requests feed for sellers and Sourcers; buyer's Open requests tab. Verified by 57 passing logic and static tests plus a whole-tree scan; **SQL and screens not run**.

## Transporters you know + automatic payout (30 Oct 2026, item 4) and item 2 fixes
See `docs/TRANSPORTERS_AND_PAYOUTS.md`. Item 2 review fixes (migration `…130000`): profile guard regression (would have blocked server-side verification decisions), and broadcast alerts now reach WhatsApp/Telegram by default (the database previously defaulted every type with no saved preference to in-app only).
