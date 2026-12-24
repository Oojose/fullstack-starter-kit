# Production deployment gates

Production Edge Functions are deployed only by the manual `Deploy Supabase Edge Functions` workflow.

## Protect `main`

In GitHub repository settings, configure a ruleset for `main`:

- Require pull requests; disallow direct pushes, force pushes and branch deletion.
- Require at least one approval and dismiss stale approvals after new commits.
- Require all conversations to be resolved.
- Require the security workflow checks and the Vercel production/preview checks to pass.
- Require branches to be up to date before merging.
- Do not allow administrators or automation to bypass the rules.

The GitHub App connected to this repository cannot change repository administration settings. These rules must be enabled by a repository administrator.

## Protect the `production` environment

Configure the GitHub `production` environment with required reviewers, prevent self-review, and store `SUPABASE_ACCESS_TOKEN` and `SUPABASE_ANON_KEY` as environment secrets. Do not store EscrowPay credentials in browser variables.

## Approved deployment procedure

1. Merge a reviewed PR to `main` only after all required CI checks and its Vercel preview pass.
2. Copy the exact merged `main` commit SHA.
3. Manually dispatch **Deploy Supabase Edge Functions** from the `main` branch and enter that SHA.
4. The workflow independently verifies that the SHA is current `main`, is associated with a merged PR, and has a successful `security` push workflow.
5. A production environment reviewer approves the deployment.
6. The workflow pins `ESCROWPAY_ENV=test`, deploys with `--prune`, probes gateway-exempt functions, downloads the deployed source, and fails unless deployed Edge Function source matches the approved commit.

Live payments remain disabled. Moving to live requires a separately reviewed change to the environment pin, credential-context verification, and a new sandbox acceptance gate.
