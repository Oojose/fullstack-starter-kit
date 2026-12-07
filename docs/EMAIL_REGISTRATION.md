# Registration policy

New TES accounts are created with an email address and a chosen username. Phone-number-based registration is deferred.

- Email is the only sign-up identifier; the user confirms the email link.
- Usernames may be ordinary handles (3–20 letters, digits or underscores) or a valid international phone number.
- Nigerian local phone formats are normalized to E.164 (for example, `0803 123 4567` becomes `+2348031234567`).
- A phone-shaped username is only a chosen handle. It does not prove control of that number, is not stored as a verified contact number, and does not complete phone verification.
- New phone-only Auth users are rejected by the database profile-creation trigger. Existing phone-authenticated users can still sign in during the transition; use email for newly created accounts.

The app hides phone registration, and the database trigger enforces the email requirement even if a client bypasses the UI. The Supabase Auth phone provider can be disabled later when existing phone-auth accounts have been migrated; disabling it now would also affect phone sign-in for those legacy accounts.

Email confirmation behavior still depends on the project's Supabase Auth email-confirmation setting. Do not turn off email confirmation merely to bypass delivery issues.
