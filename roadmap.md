# TES improvement roadmap

## Production-readiness request
- [ ] Stabilize the preview and resolve real frontend/backend compatibility errors without weakening type or security checks.
- [ ] Review and verify the core user and administrator journeys, responsive layout, and safe withdrawal status handling.
- [ ] Run focused tests and confirm what can be verified in this environment.
- [ ] Identify remaining production-only blockers (Supabase branch access, populated RLS test users, payment credentials, backups/PITR, and Sentry) without applying branch-only changes to production.

## November 7 branch update
- [x] Copy uploaded source, replacing overlaps; preserve all 63 Edge Functions in reference/branch-functions because direct import was blocked. GitHub sync cannot be inspected here.
- [ ] Apply all supplied SQL with required grants to a Supabase branch; 83 originals and grant-adjusted copies are staged in reference/branch-migrations and reference/branch-ready-migrations. Blocked until branch-targeted access is available; historical grants still need branch validation.
- [ ] Deploy all supplied Edge Functions to that branch; blocked until branch-targeted access is available.
- [ ] Run cross-user RLS integration tests with populated branch-only accounts; attempted run skipped all 8 tests because settings are absent. Supplied orders/messages checks also need known private fixtures to prove isolation.
- [ ] Enable PITR and complete an isolated test restore; blocked by Supabase management access and paid add-on approval.
- [ ] Enable Sentry; blocked because the connection was skipped.
- [ ] Resolve copied-source compatibility errors; current preview reports type errors, so the copied app is not verified running.

- [ ] Refresh shared design, logo, navigation and account interfaces.
- [ ] Separate and secure administrator access with database-validated permissions.
- [ ] Verify installed schema and deploy safe existing backend functions.
- [ ] Improve withdrawal reliability and document live payment blockers.
- [ ] List production credentials and setup requirements.
- [ ] Run focused tests and check desktop/mobile journeys.
## Latest package import
- [x] Copy tes-security-ux-legal_2 package into matching app and function folders, replacing overlaps.
- [x] Deploy the package’s 21 Edge Functions.
- [ ] Apply roles-and-broadcasts SQL: blocked because the supplied SQL creates tables without required grants; preserve unchanged pending corrected SQL.

## Final package import
- [x] Copy tes-final.zip app source, replacing overlaps unchanged.
- [x] Deploy all 61 included Edge Functions to the connected Supabase.
- [ ] Apply final-package SQL updates: blocked by missing table grants in supplied SQL; copy-only instruction prevents changing it.
