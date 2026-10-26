# What still has to be done outside the code

This is a checklist, not legal advice. None of it is done by this build.

## Legal and regulatory
- **Adjudication terms** (`adjudication_terms`, v1) are a draft that has not been reviewed by a lawyer. Binding jury decisions and any waiver of court rights depend on their wording and on local law. Get them reviewed before anyone is asked to accept them.
- Money handling: confirm with a Nigerian financial-services lawyer what licence or partner arrangement is needed to hold customer funds, run escrow, and offer wallets (the build assumes a licensed partner holds the money; the ledger is TES's record, not a licence).
- Consumer protection, e-commerce and data rules per country before enabling it: Nigeria's data protection law, and the rules of any country you switch on. Each country's `verification_days` and `tracking_days` are placeholders until your counsel sets them.
- KYC/AML obligations (customer due diligence, sanctions screening, suspicious-activity reporting, record keeping, a named compliance officer) depend on your licence. The product provides the workflow and evidence trail; it does not make you compliant.
- Terms of service, privacy notice, consent text for identity checks (`ng-v1` is a placeholder identifier, not reviewed text), and a cookie/storage notice if required.

## Operations
- Name who holds each staff role; run the first-staff bootstrap in `supabase/README.md`; review role holders regularly.
- Define the support and dispute service levels you will actually meet. The response targets in the database are defaults.
- Decide the review threshold and daily limit for deposits (`deposit_settings`), the dispute settings (high-value threshold, appeal window), and the jury policy.
- Schedule the jobs listed in `supabase/README.md`; monitor them.
- Run a restore test and set backup retention. Set alerting on failed webhooks, stuck withdrawals and held deposits.
- Penetration test and a review of Supabase settings (JWT expiry, email confirmation, rate limits, storage limits) before launch.
- Train mediators and reviewers; the database logs sensitive access, but people must know when they may look.

## Product decisions still open
- Which identity, screening, map/routing and exchange-rate providers to use (see `docs/PROVIDERS.md`).
- Whether and how to compensate community panel members (policy forbids anything that depends on the outcome).
- Which countries to open and in what order.
