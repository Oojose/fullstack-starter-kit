import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import { supportDemo, disputeDemo, juryDemo, verificationDemo, moneyDemo, logisticsDemo, staffDemo, type PartyHint } from "@/lib/trustDemo";
import type {
  CountryRow, DisputeCase, DisputeListItem, DisputeProposal, DisputeQueueRow, JuryAssignment, JuryProfile, LogisticsAlert, MyVerification, PaymentMethodOption,
  ShipmentView, StaffRow, SupportCategory, SupportMessage, SupportQueueRow, SupportTicket, VerificationQueueRow, WalletSummary,
} from "@/types/trust";

/**
 * Support, disputes, jury, verification, wallet summary, countries and tracking. In production every call is a database function that re-checks who is
 * asking (staff roles, party membership, separation of duties); the screens only decide what to show. In the demo build the same calls run against a local twin.
 */
function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
/* eslint-disable @typescript-eslint/no-explicit-any */
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new RepositoryError(error.message, error.code === "42501" ? "auth" : "business");
  return data as T;
}
/** Demo calls throw plain Errors; surface them the way production errors surface. */
function demo<T>(fn: () => T): Promise<T> { try { return Promise.resolve(fn()); } catch (e) { return Promise.reject(new RepositoryError(e instanceof Error ? e.message : "Something went wrong.", "business")); } }

export const supportRepository = {
  open(i: { category: SupportCategory; subject: string; body: string; related?: { type: string; id: string } }): Promise<SupportTicket> {
    if (!isProductionMode) return demo(() => supportDemo.open(i.category, i.subject, i.body, i.related));
    return rpc("support_open_ticket", { p_category: i.category, p_subcategory: null, p_subject: i.subject, p_body: i.body, p_related_type: i.related?.type ?? null, p_related_id: i.related?.id ?? null });
  },
  async mine(): Promise<SupportTicket[]> {
    if (!isProductionMode) return demo(() => supportDemo.mine());
    const { data, error } = await client().from("support_tickets").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []) as SupportTicket[];
  },
  async get(ticketId: string, staff = false): Promise<{ ticket: SupportTicket; messages: SupportMessage[] }> {
    if (!isProductionMode) return demo(() => supportDemo.get(ticketId, staff));
    const db = client();
    const [t, m] = await Promise.all([db.from("support_tickets").select("*").eq("id", ticketId).single(), db.from("support_ticket_messages").select("*").eq("ticket_id", ticketId).order("created_at")]);
    if (t.error) throw new RepositoryError(t.error.message, "network");
    return { ticket: t.data as SupportTicket, messages: (m.data ?? []) as SupportMessage[] };
  },
  post(ticketId: string, body: string, internal = false, staff = false): Promise<void> {
    if (!isProductionMode) return demo(() => supportDemo.post(ticketId, body, internal, staff));
    return rpc("support_post_message", { p_ticket: ticketId, p_body: body, p_internal: internal });
  },
  setStatus(ticketId: string, status: string, note?: string): Promise<void> {
    if (!isProductionMode) return demo(() => supportDemo.setStatus(ticketId, status as never, note));
    return rpc("support_set_status", { p_ticket: ticketId, p_status: status, p_note: note ?? null });
  },
  assignToMe(ticketId: string): Promise<void> { return isProductionMode ? client().auth.getUser().then(({ data }) => rpc<void>("support_assign", { p_ticket: ticketId, p_assignee: data.user?.id })) : Promise.resolve(); },
  queue(view: string): Promise<SupportQueueRow[]> { return !isProductionMode ? demo(() => supportDemo.queue(view)) : rpc("support_list_queue", { p_view: view }); },
  metrics(): Promise<Record<string, number>> { return !isProductionMode ? demo(() => supportDemo.metrics()) : rpc("support_metrics"); },
};

export const disputeRepository = {
  /** `parties` is used only by the demo build; in production the database works out who takes part in the transaction. */
  open(i: { subjectType: "order" | "sourcing_request" | "deal" | "delivery"; subjectId: string; category: string; description: string; requested: string; amountMinor?: number; currency?: string; concern?: boolean; parties?: PartyHint[] }) {
    if (!isProductionMode) return demo(() => disputeDemo.open({ subject_type: i.subjectType, subject_id: i.subjectId, category: i.category, description: i.description, requested: i.requested, amount_minor: i.amountMinor ?? null, currency: i.currency ?? null, parties: i.parties ?? [], concern: i.concern }));
    return rpc<any>("dispute_open", { p_subject_type: i.subjectType, p_subject_id: i.subjectId, p_category: i.category, p_description: i.description, p_requested: i.requested, p_amount: i.amountMinor ?? null, p_currency: i.currency ?? null, p_concern: Boolean(i.concern) });
  },
  mine(): Promise<DisputeListItem[]> { return !isProductionMode ? demo(() => disputeDemo.mine()) : rpc("dispute_list_mine"); },
  case(disputeId: string, staff = false): Promise<DisputeCase> { return !isProductionMode ? demo(() => disputeDemo.case(disputeId, staff)) : rpc("dispute_case", { p_dispute: disputeId }); },
  addEvidence(disputeId: string, body: string): Promise<void> { return !isProductionMode ? demo(() => disputeDemo.addEvidence(disputeId, body)) : rpc("dispute_add_evidence", { p_dispute: disputeId, p_body: body }); },
  post(disputeId: string, body: string): Promise<void> { return !isProductionMode ? demo(() => disputeDemo.post(disputeId, body)) : rpc("dispute_post_message", { p_dispute: disputeId, p_body: body }); },
  respond(proposalId: string, decision: "accept" | "reject", reason?: string): Promise<string> { return !isProductionMode ? demo(() => disputeDemo.respond(proposalId, decision, reason)) : rpc("dispute_respond", { p_proposal: proposalId, p_decision: decision, p_reason: reason ?? null }); },
  // ---- mediator / staff ----
  queue(view: string): Promise<DisputeQueueRow[]> { return !isProductionMode ? demo(() => disputeDemo.queue(view)) : rpc("dispute_list_queue", { p_view: view }); },
  async assignToMe(disputeId: string): Promise<void> { if (!isProductionMode) return demo(() => disputeDemo.assign(disputeId)); const { data } = await client().auth.getUser(); return rpc("dispute_assign", { p_dispute: disputeId, p_mediator: data.user?.id }); },
  restrictChat(disputeId: string, reason: string): Promise<void> { return !isProductionMode ? demo(() => disputeDemo.restrict(disputeId, reason)) : rpc<any>("dispute_restrict_chat", { p_dispute: disputeId, p_reason: reason }).then(() => undefined); },
  liftRestriction(disputeId: string, restrictionId: string, note: string): Promise<void> { return !isProductionMode ? demo(() => disputeDemo.lift(disputeId, note)) : rpc("dispute_lift_chat_restriction", { p_restriction: restrictionId, p_note: note }); },
  saveProposal(disputeId: string, p: Pick<DisputeProposal, "summary" | "findings" | "outcome_kind" | "seller_bps" | "implementation_note">, requiredParties: string[]): Promise<void> {
    if (!isProductionMode) return demo(() => disputeDemo.saveProposal(disputeId, p));
    return rpc<any>("dispute_save_proposal", { p_dispute: disputeId, p_summary: p.summary, p_facts: [], p_evidence: [], p_findings: p.findings, p_policy: [], p_outcome: p.outcome_kind, p_seller_bps: p.seller_bps, p_fee_allocation: null, p_actions: [], p_implementation: p.implementation_note, p_required: requiredParties }).then(() => undefined);
  },
  publishProposal(disputeId: string, proposalId: string): Promise<void> { return !isProductionMode ? demo(() => disputeDemo.publish(disputeId)) : rpc("dispute_publish_proposal", { p_proposal: proposalId }); },
  escalate(disputeId: string, reason: string): Promise<void> { return !isProductionMode ? demo(() => disputeDemo.escalate(disputeId, reason)) : rpc("dispute_escalate", { p_dispute: disputeId, p_reason: reason }); },
  approveTask(taskId: string): Promise<string> { return !isProductionMode ? demo(() => { disputeDemo.approveTask(taskId); return "approved"; }) : rpc("dispute_approve_task", { p_task: taskId }); },
  /** Runs an approved payment task through the server. The database refuses anything not approved. */
  async executeTask(taskId: string): Promise<void> {
    if (!isProductionMode) return;
    const { error } = await client().functions.invoke("execute-dispute-task", { body: { taskId } });
    if (error) throw new RepositoryError(error.message, "business");
  },
  async applyHold(disputeId: string, reason: string): Promise<void> {
    if (!isProductionMode) return;
    const { error } = await client().functions.invoke("dispute-apply-hold", { body: { disputeId, reason } });
    if (error) throw new RepositoryError(error.message, "business");
  },
  verifyChain(disputeId: string): Promise<boolean> { return !isProductionMode ? Promise.resolve(true) : rpc("dispute_verify_chain", { p_dispute: disputeId }); },
};

export const juryRepository = {
  profile(): Promise<JuryProfile> { return !isProductionMode ? demo(() => juryDemo.profile()) : rpc("jury_my_profile"); },
  optIn(country: string, languages: string[]): Promise<void> { return !isProductionMode ? demo(() => juryDemo.optIn(true)) : rpc("jury_opt_in", { p_languages: languages, p_country: country, p_agree: true }); },
  optOut(): Promise<void> { return !isProductionMode ? demo(() => juryDemo.optOut()) : rpc("jury_opt_out"); },
  assignments(): Promise<JuryAssignment[]> { return !isProductionMode ? Promise.resolve([]) : rpc("jury_my_assignments"); },
  respond(assignmentId: string, response: "accept" | "decline", note?: string): Promise<string> { return rpc("jury_respond_invitation", { p_assignment: assignmentId, p_response: response, p_note: note ?? null }); },
  caseFile(assignmentId: string): Promise<any> { return rpc("jury_case_file", { p_assignment: assignmentId }); },
  vote(assignmentId: string, optionId: string | null, reasoning?: string): Promise<void> { return rpc("jury_cast_vote", { p_assignment: assignmentId, p_option: optionId, p_reasoning: reasoning ?? null }); },
  decision(disputeId: string): Promise<any> { return !isProductionMode ? Promise.resolve(null) : rpc("jury_decision_for_dispute", { p_dispute: disputeId }); },
  postDeliberation(assignmentId: string, body: string): Promise<void> { return rpc("jury_post_deliberation", { p_assignment: assignmentId, p_body: body }); },
  // ---- coordinator ----
  formPanel(disputeId: string, options: { id: string; label: string; seller_bps: number }[]): Promise<string> { return !isProductionMode ? Promise.reject(new RepositoryError("Community panels need real, eligible members, so they aren't simulated in the demo.", "business")) : rpc("jury_form_panel", { p_dispute: disputeId, p_options: options }); },
  closePanel(panelId: string, statement: string): Promise<string> { return rpc("jury_close_panel", { p_panel: panelId, p_statement: statement }); },
  fileAppeal(decisionId: string, grounds: string, statement: string): Promise<string> { return rpc("jury_file_appeal", { p_decision: decisionId, p_grounds: grounds, p_statement: statement }); },
};

export const verificationRepository = {
  mine(): Promise<MyVerification> { return !isProductionMode ? demo(() => verificationDemo.mine()) : rpc("my_verification"); },
  start(role: string, subject: "individual" | "business", country: string, consent: string): Promise<{ id: string }> { return !isProductionMode ? demo(() => verificationDemo.start(role, subject, country, consent)) : rpc("verification_start_case", { p_role: role, p_subject_type: subject, p_country: country, p_consent_version: consent }); },
  /** Production uploads the file to the private bucket under the person's own folder first; the database then records the path. */
  async addDocument(caseId: string, docType: string, file: File | null, expires: string | null): Promise<void> {
    if (!isProductionMode) return demo(() => verificationDemo.addDocument(caseId, docType, expires));
    if (!file) throw new RepositoryError("Choose a file to upload.", "business");
    const db = client(); const { data: u } = await db.auth.getUser(); if (!u.user) throw new RepositoryError("Sign in first.", "auth");
    const path = `${u.user.id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]/g, "_")}`;
    const up = await db.storage.from("verification-docs").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw new RepositoryError(up.error.message, "network");
    await rpc("verification_add_document", { p_case: caseId, p_doc_type: docType, p_path: path, p_issued: null, p_expires: expires });
  },
  submit(caseId: string): Promise<void> { return !isProductionMode ? demo(() => verificationDemo.submit(caseId)) : rpc("verification_submit_case", { p_case: caseId }); },
  capability(cap: string): Promise<{ allowed: boolean; missing: string[] }> { return !isProductionMode ? Promise.resolve({ allowed: true, missing: [] }) : rpc("my_capability", { p_capability: cap }); },
  // ---- reviewers ----
  queue(stage: string): Promise<VerificationQueueRow[]> { return !isProductionMode ? demo(() => verificationDemo.queue(stage)) : rpc("verification_review_queue", { p_stage: stage }); },
  reviewCase(caseId: string): Promise<any> { return !isProductionMode ? demo(() => verificationDemo.review(caseId)) : rpc("verification_review_case", { p_case: caseId }); },
  decide(caseId: string, decision: "approve" | "reject" | "request_info" | "escalate" | "suspend", note: string, reason?: string): Promise<void> {
    if (!isProductionMode) return demo(() => verificationDemo.decide(caseId, decision as never, note, reason));
    return rpc("verification_decide", { p_case: caseId, p_decision: decision, p_note: note, p_reason: reason ?? null });
  },
  setCheck(caseId: string, check: string, status: string, note: string): Promise<void> { if (!isProductionMode) return Promise.reject(new RepositoryError("Checks are set by the verification provider in production. The demo has no provider.", "business")); return rpc("verification_set_check", { p_case: caseId, p_check: check, p_status: status, p_note: note }); },
  async documentLink(documentId: string): Promise<string> {
    const { data, error } = await client().functions.invoke("verification-doc-url", { body: { documentId } });
    if (error) throw new RepositoryError(error.message, "business");
    return (data as { url: string }).url;
  },
};

export const moneyRepository = {
  walletSummary(balances: { available: number; reserved: number; pending: number }, currency = "NGN"): Promise<WalletSummary> { return !isProductionMode ? demo(() => moneyDemo.summary(balances, currency)) : rpc("wallet_summary"); },
  paymentMethods(country = "NG"): Promise<PaymentMethodOption[]> { return !isProductionMode ? demo(() => moneyDemo.methods(country)) : rpc("country_payment_methods_available", { p_country: country }); },
  async countries(): Promise<CountryRow[]> {
    if (!isProductionMode) return demo(() => moneyDemo.countries());
    const { data, error } = await client().from("countries").select("iso2, name, default_currency, enabled, features").order("name");
    if (error) throw new RepositoryError(error.message, "network"); return (data ?? []) as CountryRow[];
  },
  setCountry(iso2: string, enabled: boolean, note: string): Promise<void> { return !isProductionMode ? demo(() => moneyDemo.setCountry(iso2, enabled, note)) : rpc("admin_set_country", { p_iso2: iso2, p_enabled: enabled, p_features: null, p_note: note }); },
  async allMethods(): Promise<{ country: string; method: string; provider: string; currency: string; enabled: boolean; note?: string }[]> {
    if (!isProductionMode) return demo(() => moneyDemo.allMethods());
    const { data, error } = await client().from("country_payment_methods").select("country, method, provider, currency, enabled, note").order("country"); // admin policy lets admins read all
    if (error) throw new RepositoryError(error.message, "network"); return (data ?? []) as any[];
  },
  setMethod(country: string, method: string, provider: string, enabled: boolean, note: string): Promise<void> { return !isProductionMode ? demo(() => moneyDemo.setMethod(country, method, enabled, note)) : rpc("admin_set_payment_method", { p_country: country, p_method: method, p_provider: provider, p_enabled: enabled, p_note: note }); },
  heldDeposits(): Promise<any[]> { return !isProductionMode ? demo(() => moneyDemo.heldDeposits()) : rpc("deposit_list_held"); },
  decideDeposit(id: string, release: boolean, note: string): Promise<void> { return rpc("deposit_decide", { p_deposit: id, p_release: release, p_note: note }); },
};

export const logisticsRepository = {
  view(orderId: string, viewer: "buyer" | "seller" | "transporter"): Promise<ShipmentView> { return !isProductionMode ? demo(() => logisticsDemo.view(orderId, viewer)) : rpc("shipment_view", { p_order: orderId }); },
  async start(orderId: string, o?: { origin?: { lat: number; lng: number }; dest?: { lat: number; lng: number } }): Promise<string> {
    if (!isProductionMode) { logisticsDemo.start(orderId, o?.origin, o?.dest); return orderId; }
    return (await rpc<{ id: string }>("shipment_start", { p_order: orderId })).id;
  },
  setStatus(shipmentId: string, status: string): Promise<void> { return !isProductionMode ? demo(() => logisticsDemo.setStatus(shipmentId, status)) : rpc("shipment_set_status", { p_shipment: shipmentId, p_status: status }); },
  sendPoint(shipmentId: string, p: { lat: number; lng: number; accuracy: number }): Promise<string> {
    if (!isProductionMode) return demo(() => logisticsDemo.point(shipmentId, p.lat, p.lng, p.accuracy));
    return rpc("shipment_record_point", { p_shipment: shipmentId, p_lat: p.lat, p_lng: p.lng, p_accuracy: p.accuracy, p_recorded_at: new Date().toISOString() });
  },
  alerts(status = "open"): Promise<LogisticsAlert[]> { return !isProductionMode ? demo(() => logisticsDemo.alerts(status)) : rpc("logistics_alerts_list", { p_status: status }); },
  resolveAlert(alertId: string, note: string): Promise<void> { return !isProductionMode ? demo(() => logisticsDemo.resolve(alertId, note)) : rpc("logistics_alert_resolve", { p_alert: alertId, p_note: note }); },
};

export const staffRepository = {
  list(): Promise<StaffRow[]> { return !isProductionMode ? demo(() => staffDemo.list()) : rpc("admin_list_staff"); },
  setRoles(userId: string, roles: string[], active: boolean, note: string): Promise<void> { return rpc("admin_set_staff_roles", { p_user: userId, p_roles: roles, p_active: active, p_note: note }); },
  async myRoles(): Promise<string[]> {
    if (!isProductionMode) return ["support_agent", "support_lead", "dispute_mediator", "finance_operator", "verification_reviewer", "jury_coordinator", "logistics_operator"];
    return (await rpc<string[]>("my_staff_roles")) ?? [];
  },
};
