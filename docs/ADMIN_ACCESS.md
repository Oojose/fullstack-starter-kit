# Back-office and staff access

The back office lives at `/admin` on the application domain. For example: `https://your-app-domain.example/admin`.

> The staff-role route changes are in PR #6. They become available on the live site only after that PR is merged and the frontend is deployed.

## Platform administrator

1. Sign in with the account that has been provisioned as a platform administrator.
2. Open `/admin`.
3. Complete TOTP two-step verification for the current session. Admin actions require AAL2; a remembered password-only session is not enough.
4. The platform administrator sees the full back-office navigation, including users, finance, payments, staff roles, audit and platform configuration.

Platform-admin identity is a trusted database authorization assignment, not a profile field or user-editable metadata. The first platform administrator must be provisioned by the project owner through a trusted database/admin process. Do not grant this role to ordinary staff.

### Bootstrap the first platform administrator

Run this once in the Supabase SQL Editor as the project owner, replacing the UUID with the intended person's existing `auth.users.id`:

```sql
insert into public.user_roles (user_id, role)
values ('<SUPABASE_AUTH_USER_UUID>'::uuid, 'platform_admin')
on conflict (user_id, role) do nothing;
```

The `user_roles_sync_admin` trigger synchronizes the legacy `profiles.is_platform_admin` compatibility flag. Do not update that profile flag directly. The assigned account must still enrol in TOTP and complete AAL2 before using admin actions.

## Add staff

Only an existing platform administrator can grant staff roles:

1. Open `/admin/staff`.
2. Find the person's existing account and copy their Supabase user UUID.
3. Enter the UUID, select only the role(s) needed for that person's job, and provide a meaningful audit note.
4. Save. Staff cannot grant roles to themselves or change their own assignments.
5. Ask the staff member to sign in normally, open `/admin`, and complete TOTP verification.

Staff do not receive platform-admin privileges. Their menu is restricted to their assigned work area:

| Staff role | Back-office area |
|---|---|
| `support_agent`, `support_lead` | Support desk |
| `dispute_mediator` | Dispute workspace |
| `finance_operator` | Deposit review only |
| `verification_reviewer` | Verification |
| `jury_coordinator` | Community panels |
| `logistics_operator` | Delivery alerts |

Finance staff can review held deposits at `/admin/deposits`. They do not receive the platform-wide finance dashboard, withdrawal administration, payment-method configuration, or commission controls.

## Security boundary

The navigation filter is a usability layer, not the security boundary. Every staff operation is checked again by its database function or Edge Function against the assigned staff role and the current second-step session. The staff-management functions require platform-admin authorization and prohibit self-granting. Never use `user_metadata`, a client-side role flag, or a hidden route as an authorization check.

## If access is denied

- A signed-out user must sign in first.
- A signed-in user without a platform-admin or active staff assignment sees the same not-found screen as an unknown route.
- A staff member who has just been granted a role should refresh the session, sign in again if needed, and complete TOTP verification.
- If the role is correct but access still fails, the project owner should verify the active staff assignment in `public.staff_members` and the user's AAL2 session. Do not bypass MFA or change the role directly in user metadata.
