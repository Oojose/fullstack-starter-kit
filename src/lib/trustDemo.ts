import { requirePersona } from "@/lib/demo/identity";
import { canTransition, proposalOutcome, type DisputeStatus } from "@/lib/rules/disputeMachine";
import { offRouteM, judgePoint, shouldAlert } from "@/lib/rules/routeDeviation";
import type {
  DisputeCase, DisputeListItem, DisputeProposal, DisputeQueueRow, JuryProfile, LogisticsAlert, MyVerification, PaymentMethodOption, ShipmentView,
  StaffRow, SupportMessage, SupportQueueRow, SupportTicket, VerificationCase, VerificationQueueRow, WalletSummary, CountryRow, SupportCategory,
} from "@/types/trust";

/** Local twin of the trust-layer database functions, for the demo build only. Same rules, same shapes; shared across tabs through localStorage.
 *  Nothing here is used in production mode, where the database is the authority. */
interface Store {
  seq: number; tickets: SupportTicket[]; ticketUser: Record<string, string>; ticketMsgs: SupportMessage[];
  disputes: Omit<DisputeCase, "my">[]; jury: Record<string, JuryProfile>; vcases: (VerificationCase & { user_id: string; first_name: string })[];
  methods: (PaymentMethodOption & { country: string; enabled: boolean })[]; countries: CountryRow[];
  shipments: Record<string, { status: string; origin?: { lat: number; lng: number }; dest?: { lat: number; lng: number }; points: { lat: number; lng: number; acc: number; at: string; off: number | null }[]; events: { kind: string; at: string }[]; transporter: string; lastPointAt: number | null }>;
  alerts: LogisticsAlert[]; staff: StaffRow[]; deposits: { id: string; user_id: string; amount_minor: number; currency: string; status: string; reason: string; created_at: string }[];
}
const KEY = "tes_demo_trust_v1";
const now = () => new Date().toISOString();
function seed(): Store {
  return {
    seq: 100, tickets: [], ticketUser: {}, ticketMsgs: [], disputes: [], jury: {}, vcases: [], shipments: {}, alerts: [], staff: [], deposits: [],
    methods: [
      { country: "NG", method: "bank_transfer", provider: "paystack", currency: "NGN", min_minor: null, max_minor: null, enabled: false },
      { country: "NG", method: "virtual_account", provider: "paystack", currency: "NGN", min_minor: null, max_minor: null, enabled: false },
      { country: "NG", method: "card", provider: "paystack", currency: "NGN", min_minor: null, max_minor: null, enabled: false },
    ],
    countries: [{ iso2: "NG", name: "Nigeria", default_currency: "NGN", enabled: true, features: { sourcing: true, transport: true, deposits: true } }, { iso2: "GH", name: "Ghana", default_currency: "GHS", enabled: false, features: {} }, { iso2: "KE", name: "Kenya", default_currency: "KES", enabled: false, features: {} }],
  };
}
let S: Store = load();
function load(): Store { try { const r = localStorage.getItem(KEY); if (r) return { ...seed(), ...JSON.parse(r) }; } catch { /* fresh */ } return seed(); }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode */ } }
function refresh() { S = load(); }
const id = (p: string) => `${p}_${++S.seq}_${Math.random().toString(36).slice(2, 7)}`;
const me = () => requirePersona();
const refNo = (p: string) => `${p}-${String(S.seq).padStart(6, "0")}`;
const fail = (m: string): never => { throw new Error(m); };

// ---- support ---------------------------------------------------------------------------------------------------------------
const PRIORITY: Partial<Record<SupportCategory, SupportTicket["priority"]>> = { fraud_suspicious: "urgent", delivery_incident: "high", withdrawal_payout: "high", deposit_payment: "high" };
const SLA_H = { urgent: 2, high: 8, normal: 24, low: 72 } as const;
export const supportDemo = {
  open(category: SupportCategory, subject: string, body: string, related?: { type: string; id: string }): SupportTicket {
    refresh(); const u = me();
    if (subject.trim().length < 3) fail("Give your request a short title.");
    if (body.trim().length < 10) fail("Tell us a little more so we can help.");
    const priority = PRIORITY[category] ?? "normal";
    const t: SupportTicket = { id: id("tkt"), ref: refNo("TES-S"), category, subject: subject.trim(), priority, status: "open", related_type: related?.type ?? null, related_id: related?.id ?? null, sla_due_at: new Date(Date.now() + SLA_H[priority] * 3_600_000).toISOString(), created_at: now(), updated_at: now(), resolution_summary: null };
    S.tickets.unshift(t); S.ticketUser[t.id] = u.id;
    S.ticketMsgs.push({ id: id("msg"), ticket_id: t.id, author_id: u.id, author_kind: "user", author_name: u.name, visibility: "public", body: body.trim(), created_at: now() });
    save(); return t;
  },
  mine(): SupportTicket[] { refresh(); const u = me(); return S.tickets.filter((t) => S.ticketUser[t.id] === u.id); },
  get(ticketId: string, staff: boolean): { ticket: SupportTicket; messages: SupportMessage[] } {
    refresh(); const t = S.tickets.find((x) => x.id === ticketId); if (!t) return fail("Ticket not found.");
    if (!staff && S.ticketUser[t.id] !== me().id) fail("Ticket not found.");
    return { ticket: t, messages: S.ticketMsgs.filter((m) => m.ticket_id === ticketId && (staff || m.visibility === "public")) };
  },
  post(ticketId: string, body: string, internal: boolean, staff: boolean) {
    refresh(); const u = me(); const t = S.tickets.find((x) => x.id === ticketId); if (!t) return fail("Ticket not found.");
    if (!staff && S.ticketUser[t.id] !== u.id) fail("Ticket not found.");
    if (body.trim().length < 1) fail("Write a message first.");
    if (internal && !staff) fail("Only staff can write internal notes.");
    S.ticketMsgs.push({ id: id("msg"), ticket_id: ticketId, author_id: u.id, author_kind: staff ? "staff" : "user", author_name: staff ? "TES Support" : u.name, visibility: internal ? "internal" : "public", body: body.trim(), created_at: now() });
    if (staff && !internal && t.status !== "resolved") t.status = "awaiting_user"; if (!staff && t.status === "awaiting_user") t.status = "open";
    t.updated_at = now(); save();
  },
  setStatus(ticketId: string, status: SupportTicket["status"], note?: string) {
    refresh(); const t = S.tickets.find((x) => x.id === ticketId); if (!t) return fail("Ticket not found.");
    if (["resolved", "escalated"].includes(status) && !note?.trim()) fail("A note is required.");
    t.status = status; t.updated_at = now(); if (status === "resolved") t.resolution_summary = note ?? null; save();
  },
  queue(view: string): SupportQueueRow[] {
    refresh(); const open = (t: SupportTicket) => !["resolved", "closed"].includes(t.status);
    const f: Record<string, (t: SupportTicket) => boolean> = { unassigned: (t) => open(t), mine: () => false, awaiting_user: (t) => t.status === "awaiting_user", escalated: (t) => t.status === "escalated", overdue: (t) => open(t) && new Date(t.sla_due_at) < new Date(), resolved: (t) => !open(t) };
    return S.tickets.filter(f[view] ?? (() => true)).map((t) => ({ id: t.id, ref: t.ref, subject: t.subject, category: t.category, priority: t.priority, status: t.status, assigned_to: null, assignee_name: null, user_name: S.ticketMsgs.find((m) => m.ticket_id === t.id && m.author_kind === "user")?.author_name ?? "User", sla_due_at: t.sla_due_at, overdue: open(t) && new Date(t.sla_due_at) < new Date(), created_at: t.created_at, updated_at: t.updated_at, reopened_count: 0 }));
  },
  metrics() { refresh(); const open = S.tickets.filter((t) => !["resolved", "closed"].includes(t.status)); return { opened: S.tickets.length, open: open.length, overdue: open.filter((t) => new Date(t.sla_due_at) < new Date()).length, resolved: S.tickets.length - open.length }; },
};

// ---- disputes --------------------------------------------------------------------------------------------------------------
export interface PartyHint { user_id: string; party_role: string; name: string }
function ev(d: Omit<DisputeCase, "my">, kind: string, detail: Record<string, unknown> = {}, actor: string | null = null) { d.events.push({ seq: d.events.length + 1, kind, detail, actor_id: actor, created_at: now() }); d.dispute.updated_at = now(); }
function setStatus(d: Omit<DisputeCase, "my">, to: DisputeStatus) { if (!canTransition(d.dispute.status, to)) fail(`A dispute that is ${d.dispute.status.replace("_", " ")} can't move to ${to.replace("_", " ")}.`); d.dispute.status = to; ev(d, "status", { to }); }
function findD(disputeId: string) { const d = S.disputes.find((x) => x.dispute.id === disputeId); return d ?? fail("Dispute not found."); }
export const disputeDemo = {
  open(i: { subject_type: string; subject_id: string; category: string; description: string; requested: string; amount_minor: number | null; currency: string | null; parties: PartyHint[]; concern?: boolean }) {
    refresh(); const u = me();
    if (i.description.trim().length < 20) fail("Describe what happened in at least a couple of sentences.");
    if (!i.parties.some((p) => p.user_id === u.id)) fail("You can only open a dispute on a transaction you take part in.");
    if (S.disputes.some((d) => d.dispute.subject_id === i.subject_id && !["resolved", "withdrawn", "closed"].includes(d.dispute.status))) fail("There is already an open dispute on this transaction.");
    const d: Omit<DisputeCase, "my"> = { dispute: { id: id("dsp"), ref: refNo("TES-D"), subject_type: i.subject_type, subject_id: i.subject_id, opened_by: u.id, category: i.category, description: i.description.trim(), requested_outcome: i.requested.trim() || "Resolution of the problem", amount_minor: i.amount_minor, currency: i.currency, status: "opened", urgency: i.concern ? "high" : "normal", safety_or_fraud_concern: Boolean(i.concern), mediator_id: null, hold_applied: false, resolution_summary: null, created_at: now(), updated_at: now() },
      participants: i.parties, events: [], evidence: [{ id: id("evd"), kind: "statement", author_id: u.id, body: i.description.trim(), attachments: [], created_at: now() }], bundle: [], info_requests: [], messages: [], restrictions: [], proposals: [], tasks: [] };
    ev(d, "opened", { category: i.category }, u.id); S.disputes.unshift(d); save(); return d.dispute;
  },
  mine(): DisputeListItem[] {
    refresh(); const u = me();
    return S.disputes.filter((d) => d.participants.some((p) => p.user_id === u.id)).map((d) => ({ id: d.dispute.id, ref: d.dispute.ref, subject_type: d.dispute.subject_type, subject_id: d.dispute.subject_id, category: d.dispute.category, status: d.dispute.status, created_at: d.dispute.created_at, updated_at: d.dispute.updated_at, party_role: d.participants.find((p) => p.user_id === u.id)!.party_role,
      needs_my_response: d.proposals.some((p) => p.status === "published" && p.required_parties.includes(u.id) && !p.responses.some((r) => r.user_id === u.id)) }));
  },
  case(disputeId: string, staff: boolean): DisputeCase {
    refresh(); const u = me(); const d = findD(disputeId); const party = d.participants.some((p) => p.user_id === u.id);
    if (!party && !staff) fail("You don't have access to this dispute.");
    return { ...JSON.parse(JSON.stringify(d)), proposals: d.proposals.filter((p) => staff || p.status !== "draft"), my: { user_id: u.id, is_party: party, is_mediator: staff, is_staff: staff } };
  },
  addEvidence(disputeId: string, body: string) { refresh(); const u = me(); const d = findD(disputeId); if (!d.participants.some((p) => p.user_id === u.id)) fail("You don't have access to this dispute."); if (body.trim().length < 3) fail("Add some detail."); d.evidence.push({ id: id("evd"), kind: "statement", author_id: u.id, body: body.trim(), attachments: [], created_at: now() }); ev(d, "evidence_added", {}, u.id); save(); },
  post(disputeId: string, body: string) {
    refresh(); const u = me(); const d = findD(disputeId); const party = d.participants.some((p) => p.user_id === u.id);
    if (!party) fail("You don't have access to this dispute.");
    if (d.restrictions.some((r) => !r.lifted_at)) fail("Direct chat between the parties is paused on this case. Use this thread instead; the mediator reads it.");
    d.messages.push({ id: id("dm"), author_id: u.id, author_kind: "party", body: body.trim(), created_at: now() }); save();
  },
  assign(disputeId: string) { refresh(); const u = me(); const d = findD(disputeId); d.dispute.mediator_id = u.id; if (d.dispute.status === "opened") setStatus(d, "investigating"); save(); },
  restrict(disputeId: string, reason: string) { refresh(); const d = findD(disputeId); if (reason.trim().length < 10) fail("A written reason is required to pause chat."); d.restrictions.push({ id: id("rs"), reason: reason.trim(), created_at: now(), lifted_at: null }); ev(d, "chat_restricted", { reason }); save(); },
  lift(disputeId: string, note: string) { refresh(); const d = findD(disputeId); if (note.trim().length < 5) fail("A note is required."); d.restrictions.forEach((r) => { if (!r.lifted_at) r.lifted_at = now(); }); ev(d, "chat_restriction_lifted", { note }); save(); },
  saveProposal(disputeId: string, p: Pick<DisputeProposal, "summary" | "findings" | "outcome_kind" | "seller_bps" | "implementation_note">) {
    refresh(); const d = findD(disputeId); if (!["investigating", "proposal_out"].includes(d.dispute.status)) fail("A proposal can only be drafted while the dispute is being investigated.");
    if (p.outcome_kind === "split" && (p.seller_bps === null || p.seller_bps < 0 || p.seller_bps > 10000)) fail("Choose the seller's share.");
    const bps = p.outcome_kind === "release_to_seller" ? 10000 : p.outcome_kind === "refund_buyer" ? 0 : p.outcome_kind === "split" ? p.seller_bps : null;
    const version = d.proposals.length + 1; d.proposals.forEach((x) => { if (x.status === "draft" || x.status === "published") x.status = "superseded"; });
    d.proposals.push({ id: id("prp"), version, status: "draft", summary: p.summary, established_facts: [], findings: p.findings, outcome_kind: p.outcome_kind, seller_bps: bps, fee_allocation: null, required_actions: [], implementation_note: p.implementation_note, required_parties: d.participants.filter((x) => ["buyer", "seller", "client", "sourcer"].includes(x.party_role)).map((x) => x.user_id), response_deadline: null, published_at: null, responses: [] }); save();
  },
  publish(disputeId: string) {
    refresh(); const d = findD(disputeId); const p = d.proposals.find((x) => x.status === "draft"); if (!p) return fail("There is no draft to publish.");
    if (p.summary.trim().length < 20 || p.findings.trim().length < 20) fail("A proposal needs a summary and findings (at least a couple of sentences each).");
    p.status = "published"; p.published_at = now(); p.response_deadline = new Date(Date.now() + 72 * 3_600_000).toISOString();
    if (d.dispute.status === "investigating") setStatus(d, "proposal_out"); ev(d, "proposal_published", { version: p.version }); save();
  },
  respond(proposalId: string, decision: "accept" | "reject", reason?: string): string {
    refresh(); const u = me(); const d = S.disputes.find((x) => x.proposals.some((p) => p.id === proposalId)) ?? fail("Proposal not found."); const p = d.proposals.find((x) => x.id === proposalId)!;
    if (p.status !== "published") fail("This proposal is no longer open for answers."); if (!p.required_parties.includes(u.id)) fail("This proposal doesn't need your answer.");
    if (p.responses.some((r) => r.user_id === u.id)) fail("You already answered this version.");
    if (decision === "reject" && (reason ?? "").trim().length < 5) fail("Say briefly why you're rejecting it.");
    p.responses.push({ user_id: u.id, decision, reason: reason ?? null, created_at: now() });
    const out = proposalOutcome(p.required_parties, p.version, p.responses.map((r) => ({ userId: r.user_id, decision: r.decision, proposalVersion: p.version })));
    if (out === "rejected") { p.status = "rejected"; setStatus(d, "escalated"); ev(d, "proposal_rejected", { version: p.version }); }
    if (out === "accepted") { p.status = "accepted"; setStatus(d, "accepted"); if (p.outcome_kind !== "no_financial_action") { d.tasks.push({ id: id("tsk"), kind: "settlement", status: "pending_approval", amount_minor: d.dispute.amount_minor ?? 0, currency: d.dispute.currency, failure_reason: null, needs_second_approval: (d.dispute.amount_minor ?? 0) >= 50_000_000, created_at: now() }); } else setStatus(d, "resolved"); }
    save(); return out;
  },
  escalate(disputeId: string, reason: string) { refresh(); const d = findD(disputeId); if (reason.trim().length < 10) fail("Say why this is being escalated."); setStatus(d, "escalated"); save(); },
  approveTask(taskId: string) { refresh(); for (const d of S.disputes) { const t = d.tasks.find((x) => x.id === taskId); if (t) { t.status = "succeeded"; if (d.dispute.status === "accepted") { setStatus(d, "executing"); setStatus(d, "resolved"); } ev(d, "task_succeeded", { task: taskId }); save(); return; } } fail("Task not found."); },
  queue(view: string): DisputeQueueRow[] {
    refresh(); const m: Record<string, (s: DisputeStatus) => boolean> = { new: (s) => s === "opened", investigating: (s) => s === "investigating", proposals: (s) => s === "proposal_out", escalated: (s) => ["escalated", "jury_voting", "decided", "appealed"].includes(s), executing: (s) => ["accepted", "executing"].includes(s), closed: (s) => ["resolved", "closed", "withdrawn"].includes(s) };
    return S.disputes.filter((d) => (m[view] ?? (() => true))(d.dispute.status)).map((d) => ({ id: d.dispute.id, ref: d.dispute.ref, subject_type: d.dispute.subject_type, category: d.dispute.category, status: d.dispute.status, urgency: d.dispute.urgency, safety_or_fraud_concern: d.dispute.safety_or_fraud_concern, amount_minor: d.dispute.amount_minor, currency: d.dispute.currency, mediator_id: d.dispute.mediator_id, mediator_name: d.dispute.mediator_id ? "Assigned" : null, created_at: d.dispute.created_at, updated_at: d.dispute.updated_at, overdue: false }));
  },
};

// ---- jury (demo: opt-in only; a panel needs real, eligible, unconnected members) --------------------------------------------------
export const juryDemo = {
  profile(): JuryProfile { refresh(); return S.jury[me().id] ?? { opted_in: false, confidentiality_agreed_at: null }; },
  optIn(agree: boolean) { refresh(); if (!agree) fail("You need to agree to keep cases confidential."); S.jury[me().id] = { opted_in: true, confidentiality_agreed_at: now() }; save(); },
  optOut() { refresh(); S.jury[me().id] = { opted_in: false, confidentiality_agreed_at: null }; save(); },
};

// ---- verification ------------------------------------------------------------------------------------------------------------
const NG_CHECKS: Record<string, string[]> = { buyer: ["contact", "identity"], seller: ["contact", "identity", "payout"], sourcer: ["contact", "identity", "payout"], agent: ["contact", "identity", "aml", "role_credential", "payout"] };
const NG_REQUIRED_DOCS: Record<string, string[]> = { agent: ["drivers_license", "vehicle_registration"] };
export const verificationDemo = {
  mine(): MyVerification {
    refresh(); const u = me(); const cases = S.vcases.filter((c) => c.user_id === u.id);
    const ok = (t: string) => cases.some((c) => c.checks.some((k) => k.check_type === t && k.status === "passed"));
    return { summary: { account_created: true, contact_verified: ok("contact"), identity_verified: ok("identity"), business_verified: ok("business"), aml_screened: ok("aml"), role_credentials_verified: ok("role_credential"), payout_verified: ok("payout") }, cases: cases.map(({ user_id: _u, first_name: _f, ...c }) => c) };
  },
  start(role: string, subject: "individual" | "business", country: string, consent: string): VerificationCase {
    refresh(); const u = me(); if (country !== "NG") fail("Verification for this country and role is not available yet."); if (consent !== "ng-v1") fail("Please read and accept the current consent notice.");
    const have = S.vcases.find((c) => c.user_id === u.id && c.role === role && c.subject_type === subject && c.stage !== "rejected"); if (have) return have;
    const c = { id: id("vc"), user_id: u.id, first_name: u.name.split(" ")[0], ref: refNo("TES-V"), role, subject_type: subject, country, stage: "draft", submitted_at: null, decided_at: null, rejection_reason: null, checks: (NG_CHECKS[role] ?? ["contact", "identity"]).map((t) => ({ check_type: t as never, status: "not_started", expires_at: null })), documents: [] };
    S.vcases.push(c); save(); return c;
  },
  addDocument(caseId: string, docType: string, expires: string | null) {
    refresh(); const c = S.vcases.find((x) => x.id === caseId && x.user_id === me().id) ?? fail("Case not found."); if (!["draft", "info_requested"].includes(c.stage)) fail("Documents can only be added while the case is a draft or more information was requested.");
    if (expires && new Date(expires) <= new Date()) fail("That document has already expired.");
    c.documents.push({ id: id("doc"), doc_type: docType, status: "uploaded", expires_at: expires, rejected_reason: null }); save();
  },
  submit(caseId: string) {
    refresh(); const c = S.vcases.find((x) => x.id === caseId && x.user_id === me().id) ?? fail("Case not found.");
    const missing = (NG_REQUIRED_DOCS[c.role] ?? []).filter((t) => !c.documents.some((d) => d.doc_type === t && ["uploaded", "accepted"].includes(d.status))); if (missing.length) fail(`Missing required documents: ${missing.join(", ")}.`);
    c.stage = "submitted"; c.submitted_at = now(); c.checks.forEach((k) => { if (k.status === "not_started" && k.check_type !== "contact") k.status = "pending"; }); save();
  },
  queue(stage: string): VerificationQueueRow[] { refresh(); return S.vcases.filter((c) => stage === "all" || c.stage === stage).map((c) => ({ id: c.id, ref: c.ref, role: c.role, subject_type: c.subject_type, country: c.country, stage: c.stage, risk_level: "low", escalated: false, submitted_at: c.submitted_at, first_name: c.first_name, pending_checks: c.checks.filter((k) => ["pending", "needs_review"].includes(k.status)).length, failed_checks: c.checks.filter((k) => k.status === "failed").length, docs_expiring_30d: 0 })); },
  review(caseId: string) { refresh(); const c = S.vcases.find((x) => x.id === caseId) ?? fail("Case not found."); return { case: { id: c.id, ref: c.ref, role: c.role, subject_type: c.subject_type, country: c.country, stage: c.stage, submitted_at: c.submitted_at }, name: c.first_name, checks: c.checks.map((k) => ({ ...k, provider: null, summary: {} })), documents: c.documents, events: [] }; },
  decide(caseId: string, decision: "approve" | "reject" | "request_info", note: string, reason?: string) {
    refresh(); const c = S.vcases.find((x) => x.id === caseId) ?? fail("Case not found."); if (note.trim().length < 5) fail("A review note is required.");
    if (decision === "approve") {
      // In demo there is no identity provider. The reviewer's confirmation stands in for the provider result, and the screen says so.
      c.checks.forEach((k) => { if (!["payout", "contact"].includes(k.check_type)) k.status = "passed"; }); c.documents.forEach((d) => { if (d.status === "uploaded") d.status = "accepted"; }); c.stage = "verified";
    } else if (decision === "reject") { if ((reason ?? "").trim().length < 5) fail("Give the person a reason they can act on."); c.stage = "rejected"; c.rejection_reason = reason ?? null; }
    else { if ((reason ?? "").trim().length < 5) fail("Say what you need."); c.stage = "info_requested"; }
    c.decided_at = now(); save();
  },
};

// ---- wallet, countries, payment methods ---------------------------------------------------------------------------------------
export const moneyDemo = {
  methods(country: string): PaymentMethodOption[] { refresh(); return S.methods.filter((m) => m.country === country && m.enabled && S.countries.find((c) => c.iso2 === country)?.enabled).map(({ country: _c, enabled: _e, ...m }) => m); },
  allMethods() { refresh(); return S.methods; },
  setMethod(country: string, method: string, enabled: boolean, note: string) { refresh(); if (note.trim().length < 5) fail("A note is required."); const m = S.methods.find((x) => x.country === country && x.method === method) ?? fail("That method is not configured for this country."); m.enabled = enabled; save(); },
  countries(): CountryRow[] { refresh(); return S.countries; },
  setCountry(iso2: string, enabled: boolean, note: string) { refresh(); if (note.trim().length < 5) fail("A note is required."); (S.countries.find((c) => c.iso2 === iso2) ?? fail("Unknown country.")).enabled = enabled; save(); },
  summary(balances: { available: number; reserved: number; pending: number }, currency: string): WalletSummary {
    refresh(); const u = me(); const v = S.vcases.filter((c) => c.user_id === u.id);
    const idOk = v.some((c) => c.checks.some((k) => k.check_type === "identity" && k.status === "passed")); const poOk = v.some((c) => c.checks.some((k) => k.check_type === "payout" && k.status === "passed"));
    const missing = [!idOk && "identity", !poOk && "payout"].filter(Boolean) as string[];
    return { balances: [{ currency, available_minor: balances.available, reserved_minor: balances.reserved, pending_minor: balances.pending }], pending_deposits: [], pending_withdrawals: [],
      under_dispute: S.disputes.filter((d) => d.participants.some((p) => p.user_id === u.id) && !["resolved", "withdrawn", "closed"].includes(d.dispute.status) && d.dispute.amount_minor).map((d) => ({ dispute_id: d.dispute.id, ref: d.dispute.ref, amount_minor: d.dispute.amount_minor ?? 0, currency: d.dispute.currency ?? currency, status: d.dispute.status })),
      virtual_accounts: [], withdraw: { allowed: missing.length === 0, missing } };
  },
  heldDeposits() { refresh(); return S.deposits.filter((d) => d.status === "held"); },
};

// ---- logistics ---------------------------------------------------------------------------------------------------------------------
export const logisticsDemo = {
  start(orderId: string, origin?: { lat: number; lng: number }, dest?: { lat: number; lng: number }) { refresh(); const u = me(); if (!S.shipments[orderId]) { S.shipments[orderId] = { status: "assigned", origin, dest, points: [], events: [{ kind: "assigned", at: now() }], transporter: u.id, lastPointAt: null }; save(); } },
  setStatus(orderId: string, status: string) {
    refresh(); const s = S.shipments[orderId] ?? fail("Shipment not found."); const ok = [["assigned", "picked_up"], ["picked_up", "in_transit"], ["in_transit", "arrived"]].some(([a, b]) => a === s.status && b === status);
    if (!ok) fail(`A ${s.status.replace("_", " ")} shipment can't move to ${status.replace("_", " ")}.`); s.status = status; s.events.push({ kind: status, at: now() }); save();
  },
  point(orderId: string, lat: number, lng: number, acc: number): string {
    refresh(); const s = S.shipments[orderId] ?? fail("Shipment not found."); if (!["picked_up", "in_transit"].includes(s.status)) return "not_tracking";
    const v = judgePoint({ lat, lng, accuracyM: acc, recordedAt: Date.now(), now: Date.now(), lastPointAt: s.lastPointAt, maxAccuracyM: 200, minIntervalS: 10 }); if (v !== "accept") return v;
    const off = offRouteM({ lat, lng }, null, s.origin, s.dest); s.points.push({ lat, lng, acc, at: now(), off }); s.lastPointAt = Date.now();
    if (shouldAlert(s.points.map((p) => p.off), 1500, 2) && !S.alerts.some((a) => a.shipment_id === orderId && a.status === "open")) { S.alerts.unshift({ id: id("alr"), shipment_id: orderId, order_id: orderId, kind: "off_route", distance_m: off, status: "open", created_at: now(), shipment_status: s.status, last_point_at: now() }); save(); return "recorded_alert"; }
    save(); return "recorded";
  },
  view(orderId: string, viewer: "buyer" | "seller" | "transporter"): ShipmentView {
    refresh(); const s = S.shipments[orderId]; if (!s) return { tracking: "none" }; const last = s.points[s.points.length - 1]; const active = ["picked_up", "in_transit", "arrived"].includes(s.status);
    return { tracking: last ? "available" : "no_location_yet", shipment_id: orderId, status: s.status, dest: viewer === "seller" ? null : s.dest ?? null, last_location: active && viewer !== "seller" && last ? { lat: last.lat, lng: last.lng, accuracy_m: last.acc, recorded_at: last.at } : null, stale: active && s.lastPointAt !== null && Date.now() - s.lastPointAt > 30 * 60_000, events: s.events.filter((e) => ["assigned", "picked_up", "in_transit", "arrived"].includes(e.kind)) };
  },
  alerts(status: string): LogisticsAlert[] { refresh(); return S.alerts.filter((a) => a.status === status); },
  resolve(alertId: string, note: string) { refresh(); if (note.trim().length < 5) fail("A note is required."); const a = S.alerts.find((x) => x.id === alertId) ?? fail("Open alert not found."); a.status = "resolved"; save(); },
};

export const staffDemo = { list(): StaffRow[] { refresh(); return S.staff; } };
export function resetTrustDemo() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } S = seed(); }
