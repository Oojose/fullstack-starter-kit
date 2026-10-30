# Security

## Reporting a vulnerability
Please report suspected vulnerabilities **privately** through the Help section inside TES (open a support ticket and choose "Security"), or through GitHub's private vulnerability reporting on this repository. Do not post details publicly. Include what you found, how to reproduce it, and what data could be affected. We aim to acknowledge reports within 3 working days.

Please do not access other people's data, run denial-of-service tests, or test with real money.

## What protects this application (summary — details in `supabase/SECURITY_AUDIT.md`)
* Sign-in and passwords are handled by Supabase Auth (passwords are salted and hashed with bcrypt; TES never sees or stores them).
* Every table has row-level security; users can only read and change their own rows. Money moves only through server functions.
* The back office is a separate lazy-loaded chunk, shown only after the server confirms administrator status, and every admin action is re-checked in the database.
* Secrets (payment keys, webhook secrets) exist only as Supabase Edge Function secrets. The browser holds the public anon key only.
* Provider webhooks are verified by signature; scheduled jobs by a secret; internal functions by the service-role key.
