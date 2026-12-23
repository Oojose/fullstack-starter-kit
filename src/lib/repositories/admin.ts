import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { FeeRule, VehicleMode } from "@/lib/delivery/calc";
import type { DispatchWeights } from "@/lib/dispatch";
import { DEFAULT_WEIGHTS } from "@/lib/dispatch-defaults";
import type { Order } from "@/types/domain";
import { validateSourcerWeights, validateCategorySchema, type VerificationAction, type AuditView } from "@/lib/governance";
import { DEFAULT_SOURCER_WEIGHTS, DEFAULT_CATEGORY_SCHEMAS, type SourcerWeights, type CategorySchema } from "@/lib/sourcing";
import type { SourcerProfileRec } from "@/types/records";
import { mapSourcerProfile } from "./sourcers";
import { withExtras } from "./orders";

export interface FeeRuleVersion extends FeeRule { id: string; vehicle: VehicleMode; isActive: boolean; note: string | null; createdAt: string }
export interface CommissionVersion { id: string; pct: number; isActive: boolean; note: string | null; createdAt: string }

export { DEFAULT_WEIGHTS };
export interface CategoryVersion { id: string; categoryId: string; schema: CategorySchema; isActive: boolean; note: string | null; createdAt: string }
export interface SourcerWeightsVersion { id: string; weights: SourcerWeights; isActive: boolean; note: string | null; createdAt: string }
/** Older audit rows (before summaries existed) are described from whatever the row recorded. */
// deno-lint-ignore no-explicit-any
function auditSummary(a: any): string {
  const st = a.after_state ?? {};
  if (typeof st.summary === "string") return st.summary;
  const bits = Object.entries(st).filter(([k, v]) => k !== "note" && typeof v !== "object").map(([k, v]) => `${k}: ${v}`);
  return [bits.join(", "), st.note].filter(Boolean).join(" — ") || a.action;
}

/** Non-negative finite numbers everywhere, and at least a one-minute offer timeout. */
export function weightsValid(w: DispatchWeights): boolean {
  return (Object.values(w) as number[]).every((v) => Number.isFinite(v) && v >= 0) && w.offerTimeoutMinutes >= 1;
}

function requireNote(note: string) { if (!note.trim()) throw new RepositoryError("A note explaining the change is required.", "validation"); }
function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
function fail(error: { message: string } | null) { if (error) throw new RepositoryError(error.message, "network"); }

export const adminRepository = {
  /** UI-only access probe. Staff can discover their own roles before MFA so the code screen can render; protected operations still enforce role and AAL2 in SQL or Edge Functions. */
  async access(): Promise<{ isPlatformAdmin: boolean; staffRoles: string[] }> {
    const db = client();
    const { data: auth, error: authError } = await db.auth.getUser();
    if (authError) throw new RepositoryError("Couldn't verify your signed-in account.", "auth");
    if (!auth.user) return { isPlatformAdmin: false, staffRoles: [] };
    const [{ data: admin, error: adminError }, { data: roles, error: rolesError }] = await Promise.all([
      db.rpc("caller_is_platform_admin_identity"),
      db.rpc("my_staff_roles"),
    ]);
    if (adminError || rolesError) throw new RepositoryError("Couldn't verify back-office access.", "auth");
    return { isPlatformAdmin: admin === true, staffRoles: Array.isArray(roles) ? roles : [] };
  },

  async isAdmin(): Promise<boolean> {
    const access = await this.access();
    return access.isPlatformAdmin || access.staffRoles.length > 0;
  },

  async listDisputes(): Promise<Order[]> {
    const { data, error } = await client().from("order_summaries").select("*").eq("status", "DISPUTED").order("updated_at", { ascending: true });
    fail(error);
    // deno-lint-ignore no-explicit-any
    const base = (data ?? []).map((r: any) => ({ id: r.id, buyerId: r.buyer_id, buyerName: r.buyer_name ?? "", sellerId: r.seller_id, sellerName: r.seller_name ?? "", agentId: r.agent_id, status: r.status, total: Number(r.total), currency: r.currency, deliveryDeadline: r.delivery_deadline, riskState: r.risk_state, itemSummary: r.item_summary, createdAt: r.created_at, deliveryFee: r.delivery_fee != null ? Number(r.delivery_fee) : null, feePayer: r.fee_payer ?? null, platformCommissionAmount: r.platform_commission_amount != null ? Number(r.platform_commission_amount) : null }));
    const ids = base.map((o: Order) => o.id);
    const { data: extras } = ids.length ? await client().from("order_extras").select("*").in("order_id", ids) : { data: [] };
    // deno-lint-ignore no-explicit-any
    const byId = new Map((extras ?? []).map((x: any) => [x.order_id, x]));
    return base.map((o: Order) => (byId.has(o.id) ? withExtras(o, byId.get(o.id)) : o));
  },

  async getOrderDisputeDecision(orderId: string): Promise<{ resolutionStatus: string | null; sellerPercent: 0 | 100 | null; note: string | null; decidedAt: string | null }> {
    const { data, error } = await client().rpc("admin_order_dispute_decision", { p_order_id: orderId });
    fail(error);
    const row = data?.[0];
    const percent = row?.seller_percent === 0 || row?.seller_percent === 100 ? row.seller_percent : null;
    return { resolutionStatus: row?.resolution_status ?? null, sellerPercent: percent, note: row?.resolution_note ?? null, decidedAt: row?.decided_at ?? null };
  },
  async resolveDispute(orderId: string, sellerPercent: 0 | 100, note: string): Promise<{ settled: boolean; pending: boolean; blocked: boolean; auditLogIncomplete: boolean; providerState?: string }> {
    requireNote(note);
    const { data, error } = await client().functions.invoke("resolve-dispute", { body: { orderId, sellerPercent, note } });
    if (error) throw new RepositoryError(error.message, "business");
    return { settled: Boolean(data?.settled), pending: Boolean(data?.pending), blocked: Boolean(data?.blocked), auditLogIncomplete: Boolean(data?.auditLogIncomplete), providerState: typeof data?.providerState === "string" ? data.providerState : undefined };
  },

  async listSourcingDisputes(): Promise<{ id: string; productType: string; clientName: string; sourcerName: string | null; escrowMinor: number; currency: string; sourcerAmountMinor: number; deliveryAgentAmountMinor: number; platformAmountMinor: number; deliveryCompleted: boolean; sourcerPercent: number | null; resolutionNote: string | null; sourcerSettlementMinor: number | null; deliverySettlementMinor: number | null; decisionConflict: boolean }[]> {
    const db = client();
    const [requests, factsResult] = await Promise.all([
      db.from("sourcing_requests").select("id, product_type, currency, escrow_minor, client_id, sourcer_id").eq("status", "DISPUTED").order("updated_at", { ascending: true }),
      db.rpc("admin_sourcing_dispute_facts"),
    ]);
    fail(requests.error);
    fail(factsResult.error);
    type SourcingDisputeFact = {
      request_id: string;
      sourcer_amount_minor: number;
      delivery_agent_amount_minor: number;
      platform_amount_minor: number;
      delivery_completed: boolean;
      sourcer_percent: number | null;
      resolution_note: string | null;
      sourcer_settlement_minor: number | null;
      delivery_settlement_minor: number | null;
      decision_conflict: boolean;
    };
    const facts = (factsResult.data ?? []) as unknown as SourcingDisputeFact[];
    const factsById = new Map<string, SourcingDisputeFact>(facts.map((f: SourcingDisputeFact) => [f.request_id, f]));
    // deno-lint-ignore no-explicit-any
    return (requests.data ?? []).map((r: any) => {
      const facts = factsById.get(r.id);
      return {
        id: r.id, productType: r.product_type, clientName: "Client", sourcerName: null,
        escrowMinor: Number(r.escrow_minor ?? 0), currency: r.currency,
        sourcerAmountMinor: Number(facts?.sourcer_amount_minor ?? 0),
        deliveryAgentAmountMinor: Number(facts?.delivery_agent_amount_minor ?? 0),
        platformAmountMinor: Number(facts?.platform_amount_minor ?? 0),
        deliveryCompleted: Boolean(facts?.delivery_completed),
        sourcerPercent: facts?.sourcer_percent == null ? null : Number(facts.sourcer_percent),
        resolutionNote: facts?.resolution_note ?? null,
        sourcerSettlementMinor: facts?.sourcer_settlement_minor == null ? null : Number(facts.sourcer_settlement_minor),
        deliverySettlementMinor: facts?.delivery_settlement_minor == null ? null : Number(facts.delivery_settlement_minor),
        decisionConflict: Boolean(facts?.decision_conflict),
      };
    });
  },
  async resolveSourcingDispute(requestId: string, sourcerPercent: number, note: string): Promise<{ ok: boolean; settled: boolean; pending: boolean; blocked: boolean; settlementType?: string }> {
    requireNote(note);
    const { data, error } = await client().functions.invoke("resolve-sourcing-dispute", { body: { requestId, sourcerPercent, note } });
    if (error) throw new RepositoryError(error.message, "business");
    return {
      ok: Boolean(data?.ok), settled: Boolean(data?.settled), pending: Boolean(data?.pending),
      blocked: Boolean(data?.blocked), settlementType: typeof data?.settlementType === "string" ? data.settlementType : undefined,
    };
  },

  async listFeeRules(): Promise<FeeRuleVersion[]> {
    const { data, error } = await client().from("fee_rules").select("*").order("created_at", { ascending: false }).limit(100);
    fail(error);
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, vehicle: r.vehicle_type, baseFee: Number(r.base_fee), perKmRate: Number(r.per_km_rate), crossCityMultiplier: Number(r.cross_city_multiplier), isActive: r.is_active, note: r.note, createdAt: r.created_at }));
  },
  async publishFeeRule(vehicle: VehicleMode, rule: FeeRule, note: string): Promise<void> {
    requireNote(note);
    if (rule.baseFee < 0 || rule.perKmRate < 0 || rule.crossCityMultiplier < 1) throw new RepositoryError("Fees can't be negative and the cross-city multiplier must be at least 1.", "validation");
    const { error } = await client().rpc("admin_publish_fee_rule", { p_vehicle: vehicle, p_base: rule.baseFee, p_per_km: rule.perKmRate, p_cross: rule.crossCityMultiplier, p_note: note });
    fail(error);
  },

  async listCommission(): Promise<CommissionVersion[]> {
    const { data, error } = await client().from("platform_commission_configs").select("*").order("created_at", { ascending: false }).limit(50);
    fail(error);
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, pct: Number(r.commission_pct), isActive: r.is_active, note: r.note, createdAt: r.created_at }));
  },
  async publishCommission(pct: number, note: string): Promise<void> {
    requireNote(note);
    if (!(pct >= 0 && pct <= 100)) throw new RepositoryError("Commission must be between 0 and 100%.", "validation");
    const { error } = await client().rpc("admin_publish_commission", { p_pct: pct, p_note: note });
    fail(error);
  },

  async getActiveWeights(): Promise<DispatchWeights> {
    const { data, error } = await client().from("dispatch_weight_configs").select("*").eq("is_active", true).maybeSingle();
    fail(error);
    if (!data) return DEFAULT_WEIGHTS;
    return {
      availabilityWeight: Number(data.availability_weight), serviceAreaMatchWeight: Number(data.service_area_match_weight), categoryMatchWeight: Number(data.category_match_weight),
      acceptancePerformanceWeight: Number(data.acceptance_performance_weight), completionPerformanceWeight: Number(data.completion_performance_weight), reliabilityWeight: Number(data.reliability_weight),
      ratingWeight: Number(data.rating_weight), activeWorkloadPenalty: Number(data.active_workload_penalty), recentFailurePenalty: Number(data.recent_failure_penalty), offerTimeoutMinutes: data.offer_timeout_minutes,
    };
  },
  async publishWeights(weights: DispatchWeights, note: string): Promise<void> {
    requireNote(note);
    if (!weightsValid(weights)) throw new RepositoryError("Weights can't be negative and the offer timeout must be at least 1 minute.", "validation");
    const { error } = await client().rpc("admin_publish_dispatch_weights", { p: weights, p_note: note });
    fail(error);
  },

  // ---------------------------------------------------------------- Sourcer verification (operations review)
  async listSourcers(): Promise<SourcerProfileRec[]> {
    const db = client();
    const [{ data: profiles, error }, { data: areas }] = await Promise.all([db.from("sourcer_profiles").select("*").limit(500), db.from("sourcer_service_areas").select("*").limit(2000)]);
    fail(error);
    const order: Record<string, number> = { pending: 0, unverified: 1, suspended: 2, rejected: 3, verified: 4 };
    // deno-lint-ignore no-explicit-any
    return (profiles ?? []).map((p: any) => mapSourcerProfile(p, (areas ?? []).filter((a: any) => a.sourcer_id === p.user_id))).sort((a, b) => (order[a.verification] ?? 9) - (order[b.verification] ?? 9) || a.displayName.localeCompare(b.displayName));
  },
  async reviewSourcer(userId: string, action: VerificationAction, note: string): Promise<void> {
    const { error } = await client().rpc("admin_review_sourcer", { p_user: userId, p_action: action, p_note: note });
    if (error) throw new RepositoryError(error.message, "business");
  },

  // ---------------------------------------------------------------- Audit trail (read-only)
  async listAudit(f: { entityType?: string; query?: string; action?: string } = {}): Promise<AuditView[]> {
    const db = client();
    void db.rpc("admin_audit_note_view");                                        // reading the audit log is itself recorded (at most once a minute)
    const { data, error } = await db.rpc("admin_list_audit", { p_limit: 200, p_before: null, p_action: f.action ?? null, p_entity: f.entityType ?? null });
    fail(error);
    // deno-lint-ignore no-explicit-any
    const rows: AuditView[] = (data ?? []).map((r: any) => ({ id: r.id, at: r.created_at, actorId: r.actor_user_id, actorName: r.actor_name ?? null, action: r.action, entityType: r.entity_type, entityId: r.entity_id, summary: auditSummary(r) }));
    const q2 = f.query?.trim().toLowerCase();
    return q2 ? rows.filter((r) => [r.summary, r.action, r.actorName ?? "", r.entityId ?? ""].some((x) => x.toLowerCase().includes(q2))) : rows;
  },

  // ---------------------------------------------------------------- Sourcer dispatch weights
  async getActiveSourcerWeights(): Promise<SourcerWeights> {
    const { data, error } = await client().from("sourcer_dispatch_weight_configs").select("weights").eq("is_active", true).maybeSingle();
    fail(error); return { ...DEFAULT_SOURCER_WEIGHTS, ...(data?.weights ?? {}) };
  },
  async listSourcerWeightHistory(): Promise<SourcerWeightsVersion[]> {
    const { data, error } = await client().from("sourcer_dispatch_weight_configs").select("*").order("created_at", { ascending: false }).limit(30); fail(error);
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, weights: { ...DEFAULT_SOURCER_WEIGHTS, ...r.weights }, isActive: r.is_active, note: r.note, createdAt: r.created_at }));
  },
  async publishSourcerWeights(weights: SourcerWeights, note: string): Promise<void> {
    requireNote(note);
    const bad = validateSourcerWeights(weights); if (bad) throw new RepositoryError(bad, "validation");
    const { error } = await client().rpc("admin_publish_sourcer_weights", { p: weights, p_note: note }); fail(error);
  },

  // ---------------------------------------------------------------- Category forms
  async listCategoryVersions(): Promise<CategoryVersion[]> {
    const db = client();
    const [{ data: active, error }, { data: versions }] = await Promise.all([db.from("category_schemas").select("*"), db.from("category_schema_versions").select("*").order("created_at", { ascending: false }).limit(100)]);
    fail(error);
    // deno-lint-ignore no-explicit-any
    const toSchema = (r: any, id: string, fields: unknown, label: string, allow: boolean): CategorySchema => ({ id, label, fields: (fields as CategorySchema["fields"]) ?? [], allowCustomAttributes: allow });
    // deno-lint-ignore no-explicit-any
    const hist: CategoryVersion[] = (versions ?? []).map((v: any) => ({ id: v.id, categoryId: v.category_id, schema: toSchema(v, v.category_id, v.fields, v.label, v.allow_custom_attributes), isActive: false, note: v.note, createdAt: v.created_at }));
    // deno-lint-ignore no-explicit-any
    const current: CategoryVersion[] = (active ?? []).map((a: any) => ({ id: `current_${a.id}`, categoryId: a.id, schema: toSchema(a, a.id, a.fields, a.label, a.allow_custom_attributes), isActive: true, note: null, createdAt: a.updated_at }));
    // The newest history row equal to the current schema carries the note; show only the current row for each category plus older versions.
    return [...current, ...hist.filter((h) => !current.some((c) => c.categoryId === h.categoryId && JSON.stringify(c.schema) === JSON.stringify(h.schema)))];
  },
  async publishCategorySchema(schema: CategorySchema, note: string, existingIds: string[], isNew: boolean): Promise<void> {
    requireNote(note);
    const problems = validateCategorySchema(schema, { isNew, existingIds }); if (problems.length) throw new RepositoryError(problems[0]!, "validation");
    const { error } = await client().rpc("admin_publish_category_schema", { p: schema, p_note: note }); fail(error);
  },
  defaultCategories: DEFAULT_CATEGORY_SCHEMAS,
};
