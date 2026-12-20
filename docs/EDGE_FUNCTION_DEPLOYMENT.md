# Production Edge Function deployment

The `.github/workflows/deploy-escrowpay.yml` workflow deploys every function under
`supabase/functions/` after a matching change reaches `main`. It reads
`supabase/config.toml` for each function's `verify_jwt` setting and uses
`--prune` so a function removed from the repository is also removed from the
connected Supabase project.

## Required GitHub production environment secrets

Create or open the GitHub environment named `production` and configure:

- `SUPABASE_ACCESS_TOKEN`: a Supabase personal access token authorized to deploy
  Edge Functions and manage project secrets for project
  `lsiijedcrbutnelurynw`.
- `SUPABASE_ANON_KEY`: the project's public anon/publishable key. The deployment
  workflow uses it only for unauthenticated HTTP probes; it is never used as a
  service credential.

The workflow sets the Supabase Edge Function secret
`ALLOWED_ORIGIN=https://fullstack-starter-kit-iwr4.vercel.app` after deployment.
This is the verified production Vercel domain. The shared CORS helper also
fails closed to this origin if the secret is missing, malformed, or set to `*`.

## What the workflow validates

After deploying, it sends unauthenticated POST requests (public anon key only,
no Authorization bearer) to every function configured with
`verify_jwt = false`. Each must reject the request with HTTP 401 or 403, or
return 410 if it is a retired endpoint. Any 2xx, 4xx other than the allowed
rejection statuses, or 5xx fails the deployment job.

Do not add a new `verify_jwt = false` function without an explicit webhook
signature or server-only secret guard and a corresponding unauthenticated-call
test.
