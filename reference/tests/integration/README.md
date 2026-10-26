# Integration tests (need a throwaway Supabase project)

```
SUPABASE_TEST_URL=https://<ref>.supabase.co \
SUPABASE_TEST_ANON_KEY=<anon> \
SUPABASE_TEST_SERVICE_KEY=<service-role> \
npx vitest run tests/integration
```
All migrations applied and every Edge Function deployed. Each run creates uniquely-named users and deletes them afterwards (orders and notifications they created
are left behind: use a disposable project). Not run in the build that produced these files: expect to fix field names and status codes on the first run.
