# TES production-readiness roadmap

## Verified locally
- [x] Signed-out startup reaches the public page; session bootstrap regression tests pass (6).
- [x] Client startup shows a branded, accessible loading state instead of a blank screen; checked public, sign-in, registration, and signed-out admin redirect on desktop and phone.
- [x] Sign-in and registration screens render at desktop and phone sizes without horizontal overflow.
- [x] Password-recovery errors are retryable, and account-existence responses remain indistinguishable; 8 focused tests pass and both desktop/phone layouts were checked.
- [x] Signed-out visits to `/admin` redirect to sign-in; admin access tests pass (5).
- [x] Withdrawal-safety and auth tests pass (28); provider-confirmed completion remains the only paid-out state.
- [x] Live browser checks showed no page errors or failed requests on the public and authentication screens.
- [x] Full automated suite passes: 556 tests; 8 populated RLS integration checks remain skipped without test credentials.
- [x] TypeScript check passes; `/` and the workspace catch-all have app-specific page titles and social metadata.

## Remaining readiness work
- [x] Current preview build diagnostic reports `build OK`.
- [ ] Verify authenticated buyer workspace and wallet/status journeys; a signed-in test session cannot be minted for this user-managed Supabase project.

## External blockers — do not substitute production
- [ ] Apply branch-only SQL/functions and run populated cross-user RLS tests; branch access and test accounts are unavailable.
- [ ] Enable PITR and complete a separate restore test; Supabase management access and paid setup are required.
- [ ] Enable Sentry; its connection is unavailable.
- [ ] Verify live bank withdrawals; provider production credentials/configuration are required.
