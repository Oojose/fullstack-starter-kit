# Standards this build follows — and where it falls short

You asked for the UI/UX to follow Figma/Google (Material Design) standards and the backend to
follow Supabase/Oracle/Palantir/Google/Microsoft standards. Those are broad references, so
rather than claim generic compliance, here's specifically what's implemented, which named
practice it maps to, and what's still a gap. This is a documentation + targeted-fix pass, not a
redesign — an earlier instruction in this build explicitly said not to redesign the UI, and
that still holds.

## Frontend / UI-UX

| Practice | Where | Standard it maps to |
|---|---|---|
| 4.5:1 minimum text contrast, explicit color tokens (not ad hoc hex) | `tailwind.config.ts` | WCAG 2.1 AA, Material Design color system |
| Visible focus ring on every interactive element | `src/index.css` (`:focus-visible`) | WCAG 2.4.7, Material's focus state layer |
| `prefers-reduced-motion` respected | `src/index.css` | WCAG 2.3.3 |
| 40px minimum interactive height on buttons | `components/ui/Button.tsx` (this pass) | WCAG 2.5.5 AA / a deliberate compromise short of Material's 48dp — see inline comment for why |
| Every list/detail screen has loading, empty, error and success states | every `features/*/pages.tsx` | Nielsen Norman's system-status heuristic; Material's empty-state guidance |
| 8px-multiple spacing scale | Tailwind's default spacing scale, used throughout | Material's 8dp grid |
| Semantic HTML (`<button>`, `<label htmlFor>`, `role="switch"`, `aria-pressed`, `aria-live` on toasts) | across `components/ui/*` | WCAG 4.1.2, Material accessibility guidance |

**Not done**: no accessibility audit tool (axe, Lighthouse) has actually run against this — I
can't run one in this environment. No color-contrast checker ran against the real rendered
output. No Figma file exists to diff against; "Figma standard" here means the *design-token
discipline* Figma encourages (named tokens, consistent type/spacing scale), not a specific
Figma source of truth, because none was provided.

## Backend

| Practice | Where | Standard it maps to |
|---|---|---|
| Deny-by-default row security, explicit allow policies per role | `supabase/migrations/0008_rls.sql` | Google Zanzibar-style relationship-based access control; least-privilege |
| Mutations never happen directly from the client — every write goes through an authenticated, re-validating server function | `supabase/functions/*` | The same "never trust the client" posture Stripe/enterprise payment APIs use |
| Append-only audit log with before/after state on every sensitive action | `audit_log` table, `_shared/orderHelpers.ts` | Palantir Foundry's provenance/lineage tracking — every write has a traceable actor and reason |
| Idempotent webhook ingestion via a unique `(provider, provider_event_id)` constraint | `0007_audit_webhooks.sql`, both `ingest-*-webhook` functions | Standard idempotency-key pattern (Stripe, AWS) |
| A single server-side state machine is the only path that can change an order's status | `supabase/functions/_shared/orderStateMachine.ts` | Finite-state-machine-as-source-of-truth, the same pattern behind most order/workflow engines (e.g. AWS Step Functions, Temporal) |
| Typed contracts between frontend and data (Zod schemas, generated-shape TypeScript types) | `src/types/domain.ts` | Contract-first API design |
| Money stored as `numeric`, never float | every monetary column in the migrations | Standard financial-data practice |

**Not done / honestly short of "enterprise-grade"**:
- Rate limiting covers withdrawals, sourcing messages, verification, dispute entries and call sessions; other endpoints rely on Supabase's platform limits.
- No formal data classification / retention policy (Palantir-style data governance goes well
  beyond what a schema alone provides).
- No observability stack (structured logs, tracing, dashboards) — audit_log gives you forensic
  history, not operational monitoring.
- No load testing, no SLOs defined, no multi-region/DR story.
- Provider webhooks are signature-verified (Paystack HMAC-SHA512, WhatsApp HMAC-SHA256, Telegram secret token) but none has been exercised against a live provider account.

None of this is set up to look finished when it isn't — the point of this file is so the gaps
are visible rather than implied away by name-dropping standards.
