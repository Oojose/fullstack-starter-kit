# TES — request-driven trust marketplace

Buyers, Sellers, Sourcers and Transporters transact through TES, which holds the money in a ledger-backed wallet system, records every step, and gives operations a back office to run it. Built on Vite + React + TypeScript + Tailwind on the front end and Supabase (Postgres with row-level security, Edge Functions, Storage, Realtime) on the back end.

## What is in the box
| Area | Where |
|---|---|
| User app (Buyer, Seller, Sourcer, Transporter) | `src/` — entry `index.html`, routes under `/buyer`, `/seller`, `/sourcer`, `/transporter` |
| Back office (administrators) | `src/features/admin/` — served at `/admin` in the user app **and** as a standalone entry `admin.html` |
| Database | `supabase/migrations/` (0001–0052), `supabase/seed.sql` (development only) |
| Server logic | `supabase/functions/` — Edge Functions plus pure shared rules in `_shared/` |
| Tests | `tests/unit` (bun/vitest), `supabase/tests/database` (SQL), `e2e/` (Playwright) |
| Docs | `docs/STATUS.md` (what works, what does not), `docs/PROVIDERS.md` (integrations and credentials), `docs/COMPLIANCE.md` (what remains outside the code), `docs/DESIGN.md`, `docs/JOURNEYS.md`, `docs/STANDARDS.md`, `supabase/README.md` |

The internal role id for Transporters is still `agent` in the database (existing data and enums); the interface says Transporter and the URL prefix is `/transporter` (`/agent/...` redirects).

## Two modes
`VITE_APP_MODE=demo` (default) runs entirely in the browser on a sample-data store with personas, for evaluation. `VITE_APP_MODE=production` sends every action to Supabase: reads go through row-level security, writes go through Edge Functions or admin SQL functions that re-check authority on the server. In production there is no fallback to sample data; if Supabase is unreachable the screen says so.

## Trust, disputes, verification, wallet and delivery
Support center (12 categories, private staff notes, response targets), an 8-stage dispute workflow (every required party must accept the same proposal version; execution only through approval tasks), community jury and external-review database logic, role-based staff permissions with a sensitive-access log, role-specific verification driven by provider results, provider-verified deposits into the ledger, country/currency/FX configuration, and shipment tracking with route-deviation alerts. Each has user screens and a back-office screen. What is built, tested, partial or missing is itemised in `docs/STATUS.md`.

## Back office
Overview (KPIs, active users day/week/month, period comparison), Leaderboards (top Buyers, Sellers, Sourcers, Transporters by stated measures), Users (search, review and verify accounts with a recorded note), Orders and requests, Finance (revenue vs. volume, escrow, withdrawals, per currency), Disputes, Privacy requests, delivery-fee, commission and dispatch settings (publish needs a reason and confirmation), Sourcer governance, request forms, and an Audit log. Every administrator action is written to an append-only audit log.

Reporting definitions (also shown in the UI): an *active user* is someone who took a meaningful action in the period, not someone who merely opened the app; order value (GMV) is not revenue; money is kept in minor units and is never added across currencies.

## Run it
```bash
npm install
cp .env.example .env        # demo mode needs nothing else
npm run dev                 # user app; the back office is at /admin
npm run test                # unit tests
npm run build               # builds both entries (index.html and admin.html)
```
Production setup (database, functions, secrets, cron) is in `supabase/README.md`.

## Verifying the database locally
`scripts/db-check.sh <host> <port> <user>` applies every migration to a scratch PostgreSQL 14+ database (using a small Supabase stand-in) and runs `supabase/tests/database/*.test.sql`. On a real Supabase project use `supabase test db`.

## Honest limits
See `docs/STATUS.md`. In short: provider integrations (payments, payouts, identity, WhatsApp, Telegram, calls) have not been run against any account, sandbox or live; no identity-provider adapter is included; the front-end build, linting, Playwright and Edge Functions were not executed in the build environment; there is no street map, rate feed, translation framework or general N-party transaction engine; crypto, Telegram and WhatsApp stay disabled. The database logic is the most thoroughly tested part (410 SQL assertions, 311 unit tests).
