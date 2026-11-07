/**
 * Governance rules (spec §14–§16, §17–§19, §23, §51). Pure — shared by the Edge Functions and the admin screens,
 * so the browser previews exactly what the server will accept.
 *
 *  - Sourcer verification lifecycle: a Sourcer can only SUBMIT for review; only operations can approve / reject / suspend.
 *  - Sourcer profile validation (what a Sourcer may edit about themselves).
 *  - Admin-tunable Sourcer dispatch weights.
 *  - Admin-editable category schemas (the "Request a Sourcer" forms).
 */
import type { CategorySchema, SchemaField, FieldType } from "./categorySchemas.ts";
import type { SourcerWeights } from "./sourcerMatching.ts";

// ------------------------------------------------------------------ verification lifecycle
export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected" | "suspended";
export type VerificationAction = "submit" | "approve" | "reject" | "suspend" | "reinstate";

const TRANSITIONS: Record<VerificationAction, Partial<Record<VerificationStatus, VerificationStatus>>> = {
  submit: { unverified: "pending", rejected: "pending" },
  approve: { pending: "verified" },
  reject: { pending: "rejected" },
  suspend: { verified: "suspended", pending: "suspended" },
  reinstate: { suspended: "verified" },
};
/** Actions only platform operations may take. A Sourcer can never verify, reinstate or un-suspend themselves. */
export const OPS_ONLY_ACTIONS: VerificationAction[] = ["approve", "reject", "suspend", "reinstate"];
/** Rejecting or suspending someone needs a written reason: it is shown to them and kept in the audit log. */
export const NOTE_REQUIRED_ACTIONS: VerificationAction[] = ["reject", "suspend"];

export function nextVerification(from: VerificationStatus, action: VerificationAction): VerificationStatus | null {
  return TRANSITIONS[action][from] ?? null;
}
export function reviewProblem(from: VerificationStatus, action: VerificationAction, note: string | null | undefined, actorIsOps: boolean): string | null {
  if (OPS_ONLY_ACTIONS.includes(action) && !actorIsOps) return "Only TES operations can do that.";
  if (!actorIsOps && action !== "submit") return "Only TES operations can do that.";
  if (NOTE_REQUIRED_ACTIONS.includes(action) && !note?.trim()) return action === "reject" ? "Explain why the application is rejected — the Sourcer will see this." : "Explain why the Sourcer is suspended — they will see this.";
  if (!nextVerification(from, action)) return `A Sourcer who is ${from} can't be ${action === "submit" ? "submitted for review" : action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "suspend" ? "suspended" : "reinstated"}.`;
  return null;
}
/** Rejected and suspended Sourcers are never offered work. Unverified/pending ones can be (they just rank lower). */
export const canReceiveOffers = (s: VerificationStatus): boolean => s !== "rejected" && s !== "suspended";

// ------------------------------------------------------------------ sourcer profile
export interface SourcerProfileInput {
  displayName: string; categories: string[]; offerings?: string[]; languages: string[]; handling: string[]; isAvailable: boolean;
  areas: { marketId: string | null; country: string; state: string; lga: string | null; city: string | null; radiusKm: number | null }[];
}
export const KNOWN_LANGUAGES = ["en", "yo", "ig", "ha", "pcm", "fr"];
export const KNOWN_HANDLING = ["cold_chain", "fragile", "heavy"];

export function validateSourcerProfile(p: SourcerProfileInput, knownCategoryIds: string[], knownMarketIds: string[]): Record<string, string> {
  const e: Record<string, string> = {};
  if (!p.displayName?.trim() || p.displayName.trim().length < 2) e.displayName = "Enter the name clients will see.";
  else if (p.displayName.trim().length > 80) e.displayName = "Keep the name under 80 characters.";
  if (!p.categories?.length) e.categories = "Choose at least one category you can buy.";
  else if (p.categories.some((c) => !knownCategoryIds.includes(c))) e.categories = "One of the chosen categories doesn't exist.";
  if ((p.offerings?.length ?? 0) > 30 || p.offerings?.some((o) => o.length > 60)) e.offerings = "List up to 30 things, each under 60 characters.";
  if (!p.languages?.length) e.languages = "Choose at least one language you can work in.";
  else if (p.languages.some((l) => !KNOWN_LANGUAGES.includes(l))) e.languages = "One of the chosen languages isn't supported.";
  if (p.handling?.some((h) => !KNOWN_HANDLING.includes(h))) e.handling = "One of the handling options isn't supported.";
  if (!p.areas?.length) e.areas = "Add at least one market or area you buy in — you can only be offered requests in places you serve.";
  const seen = new Set<string>();
  (p.areas ?? []).forEach((a, i) => {
    if (a.marketId && !knownMarketIds.includes(a.marketId)) e[`area_${i}`] = "That market isn't in the directory.";
    else if (!a.marketId && !a.state?.trim()) e[`area_${i}`] = "Pick a market, or at least a state.";
    else if (a.radiusKm != null && !(a.radiusKm > 0 && a.radiusKm <= 500)) e[`area_${i}`] = "A service radius must be between 1 and 500 km.";
    const k = [a.marketId ?? "", a.country, a.state, a.lga ?? "", a.city ?? ""].join("|");
    if (seen.has(k)) e[`area_${i}`] = "That area is listed twice."; seen.add(k);
  });
  return e;
}

// ------------------------------------------------------------------ sourcer dispatch weights
const WEIGHT_KEYS: (keyof SourcerWeights)[] = ["availability", "marketMatch", "categoryMatch", "proximity", "acceptance", "completion", "rating", "responseTime", "languageMatch", "verification", "disputePenalty", "workloadPenalty", "recentFailurePenalty", "proximityScaleKm", "maxWorkload", "offerTimeoutMinutes"];
export function validateSourcerWeights(w: SourcerWeights): string | null {
  for (const k of WEIGHT_KEYS) { const v = w[k]; if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return `${k} must be a non-negative number.`; }
  if (w.offerTimeoutMinutes < 1) return "The offer timeout must be at least 1 minute.";
  if (w.proximityScaleKm < 1) return "The proximity scale must be at least 1 km.";
  if (!Number.isInteger(w.maxWorkload) || w.maxWorkload < 1) return "The workload cap must be a whole number of at least 1.";
  return null;
}

// ------------------------------------------------------------------ category schemas
const FIELD_TYPES: FieldType[] = ["text", "textarea", "number", "select", "boolean"];
const KEY_RE = /^[a-z][A-Za-z0-9]{0,39}$/;
const ID_RE = /^[a-z][a-z0-9_]{1,29}$/;
/** Returns a list of human-readable problems; empty means the schema is safe to publish. */
export function validateCategorySchema(s: CategorySchema, opts: { isNew?: boolean; existingIds?: string[] } = {}): string[] {
  const out: string[] = [];
  if (!ID_RE.test(s.id)) out.push("The category id must be lowercase letters, digits or underscores, starting with a letter (2–30 characters).");
  if (opts.isNew && opts.existingIds?.includes(s.id)) out.push(`A category called "${s.id}" already exists.`);
  if (!s.label?.trim()) out.push("Give the category a name clients will see.");
  if (s.id === "general" && s.fields.some((f) => f.required)) out.push("The General category is the fallback — its fields can't be required.");
  if (s.fields.length > 25) out.push("A category can have at most 25 fields.");
  const keys: string[] = [];
  s.fields.forEach((f: SchemaField, i) => {
    const n = `Field ${i + 1}${f.label ? ` (${f.label})` : ""}`;
    if (!KEY_RE.test(f.key)) out.push(`${n}: the key must start with a lowercase letter and contain only letters and digits.`);
    if (keys.includes(f.key)) out.push(`${n}: the key "${f.key}" is used twice.`);
    keys.push(f.key);
    if (!f.label?.trim()) out.push(`${n}: needs a label.`);
    if (!FIELD_TYPES.includes(f.type)) out.push(`${n}: unknown field type.`);
    if (f.type === "select") {
      const opts2 = (f.options ?? []).map((o) => o.trim());
      if (opts2.length < 2) out.push(`${n}: a choice field needs at least two options.`);
      if (opts2.some((o) => !o)) out.push(`${n}: options can't be blank.`);
      if (new Set(opts2).size !== opts2.length) out.push(`${n}: options must be unique.`);
    }
    if (f.min != null && f.type !== "number") out.push(`${n}: only number fields have a minimum.`);
    if (f.showIf) {
      const dep = s.fields.findIndex((x) => x.key === f.showIf!.key);
      if (dep === -1) out.push(`${n}: it depends on "${f.showIf.key}", which doesn't exist.`);
      else if (dep >= i) out.push(`${n}: it can only depend on a field that comes before it.`);
      else {
        const d = s.fields[dep]!;
        if (d.type === "select" && !(d.options ?? []).includes(String(f.showIf.equals))) out.push(`${n}: "${String(f.showIf.equals)}" isn't one of ${d.label}'s options.`);
        if (d.required === false && f.required) out.push(`${n}: a required field can't depend on an optional one.`);
      }
    }
  });
  return out;
}
/** Which fields would change for clients? Used to warn an admin that open requests keep the schema they were made with. */
export function schemaDiff(before: CategorySchema | undefined, after: CategorySchema): { added: string[]; removed: string[]; changed: string[] } {
  const b = new Map((before?.fields ?? []).map((f) => [f.key, f])), a = new Map(after.fields.map((f) => [f.key, f]));
  return {
    added: [...a.keys()].filter((k) => !b.has(k)),
    removed: [...b.keys()].filter((k) => !a.has(k)),
    changed: [...a.keys()].filter((k) => b.has(k) && JSON.stringify(b.get(k)) !== JSON.stringify(a.get(k))),
  };
}

// ------------------------------------------------------------------ audit
export interface AuditView { id: string; at: string; actorId: string | null; actorName: string | null; action: string; entityType: string; entityId: string | null; summary: string }
export function filterAudit(rows: AuditView[], f: { entityType?: string; query?: string; action?: string }): AuditView[] {
  const q = f.query?.trim().toLowerCase();
  return rows.filter((r) => (!f.entityType || r.entityType === f.entityType) && (!f.action || r.action === f.action)
    && (!q || [r.summary, r.action, r.actorName ?? "", r.entityId ?? ""].some((s) => s.toLowerCase().includes(q))));
}
