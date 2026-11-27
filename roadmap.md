# TES production-readiness roadmap

## Approved plan — active work
- [ ] Resolve actual preview/type errors without weakening type checks or access controls.
- [ ] Verify sign-in, role separation, core workspace, and accurate withdrawal statuses.
- [ ] Make focused responsive/usability fixes revealed by those journeys.
- [ ] Run relevant existing tests and verify the running app on desktop and mobile.
- [ ] Record what remains unverified for production.

## External blockers — do not substitute production
- [ ] Apply branch-only SQL/functions and run populated cross-user RLS tests; branch access and test accounts are unavailable.
- [ ] Enable PITR and complete a separate restore test; Supabase management access and paid setup are required.
- [ ] Enable Sentry; its connection is unavailable.
- [ ] Verify live bank withdrawals; provider production credentials/configuration are required.
