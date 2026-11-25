# Production readiness plan

## What will change
- Resolve the app’s actual preview/type errors without loosening TypeScript, access controls, or data protections.
- Verify and repair the key sign-in, role separation, core workspace, and withdrawal-status journeys; preserve existing profiles and never claim funds arrived before the provider confirms it.
- Make focused usability and responsive improvements where those journeys reveal friction, while keeping TES’s enterprise workspace direction.
- Run the existing focused tests and verify the running app at desktop and mobile sizes; update the roadmap with what passed and what remains blocked.

## Production-only limits
- Do not apply branch-only SQL or functions to the connected production database as a substitute for branch access.
- Do not report RLS isolation, backup restore, payment settlement, or Sentry as production-verified without their required branch fixtures, provider configuration, management access, and connection.
- Keep credentials private; report required secret names and external setup steps, not secret values.

## Technical details
- Fix compatibility issues in their owning modules and add concrete regression tests for security or payment rules that change.
- Use the current app’s TanStack Start and Supabase patterns; keep UI changes in the app, and keep database/deployment operations limited to an explicitly accessible isolated branch.
- If a required external service or test account is unavailable, finish all locally verifiable work and name that blocker clearly.