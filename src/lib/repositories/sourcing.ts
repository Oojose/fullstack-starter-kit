import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import * as mockDb from "@/lib/mock-db";
import type { SourcingAction } from "@/lib/mock-db";
import type { SourcingRequestRec, SourcingQuoteRec, SourcingEventRec, SourcingOfferRec, CreateSourcingInput, SourcingVerificationRec, SourcingMessageRec, ExternalSellerRec } from "@/lib/mock-db";
import { evidenceFileProblem, kindForMime, type EvidenceItem, type EvidenceKind, type VerificationOutcome, type ClientAck } from "@/lib/collaboration";

export type { SourcingRequestRec, SourcingQuoteRec, SourcingEventRec, SourcingOfferRec, CreateSourcingInput, SourcingVerificationRec, SourcingMessageRec, ExternalSellerRec, EvidenceItem };
export interface SourcingDetail { request: SourcingRequestRec; quotes: SourcingQuoteRec[]; events: SourcingEventRec[]; myOffer: SourcingOfferRec | null; verifications: SourcingVerificationRec[] }

function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
/** Edge Function errors arrive wrapped; the useful sentence is in the JSON body of the failed response. */
async function invoke<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().functions.invoke(fn, { body });
  if (error) { let msg = error.message; try { msg = (await (error as unknown as { context: Response }).context.json()).error ?? msg; } catch { /* keep generic */ } throw new RepositoryError(msg, "business"); }
  return data as T;
}
// deno-lint-ignore no-explicit-any
const mapRequest = (r: any): SourcingRequestRec => ({
  id: r.id, clientId: r.client_id, clientName: r.client_name ?? "", clientRole: r.client_role, sourcerId: r.sourcer_id, sourcerName: r.sourcer_name ?? null, status: r.status, category: r.category, productType: r.product_type,
  quantity: Number(r.quantity), unit: r.unit, attributes: r.attributes ?? {}, marketId: r.market_id, marketName: r.preferred_market_text ?? null, country: r.country, currency: r.currency,
  budgetMinor: Number(r.max_budget_minor), reservedMinor: Number(r.reserved_minor), quotedGoodsMinor: Number(r.quoted_goods_minor ?? 0), quotedSourcerFeeMinor: Number(r.quoted_sourcer_fee_minor ?? 0), quotedDeliveryFeeMinor: Number(r.quoted_delivery_fee_minor ?? 0), quotedPlatformFeeMinor: Number(r.quoted_platform_fee_minor ?? 0), escrowMinor: Number(r.escrow_minor ?? 0), actualGoodsMinor: r.actual_goods_minor != null ? Number(r.actual_goods_minor) : null, savingMinor: r.actual_goods_minor != null ? Number(r.quoted_goods_minor ?? 0) - Number(r.actual_goods_minor) : null, purchase: null, requiredBy: r.required_by, bargainingMode: r.bargaining_mode, instructions: r.instructions, createdAt: r.created_at, updatedAt: r.updated_at,
});

export const sourcingRepository = {
  async list(): Promise<{ requests: SourcingRequestRec[]; offeredToMe: string[] }> {
    if (!isProductionMode) return mockDb.listSourcingRequests();
    const db = client(); const { data: auth } = await db.auth.getUser();
    const [{ data: reqs, error }, { data: offers }] = await Promise.all([
      db.from("sourcing_requests").select("*").order("updated_at", { ascending: false }).limit(100),
      db.from("sourcing_offers").select("request_id").eq("sourcer_id", auth.user?.id ?? "").eq("status", "offered"),
    ]);
    if (error) throw new RepositoryError(error.message, "network");
    return { requests: (reqs ?? []).map(mapRequest), offeredToMe: (offers ?? []).map((o: { request_id: string }) => o.request_id) };
  },

  async get(id: string): Promise<SourcingDetail | null> {
    if (!isProductionMode) return mockDb.getSourcingDetail(id);
    const db = client(); const { data: auth } = await db.auth.getUser();
    const { data: r, error } = await db.from("sourcing_requests").select("*").eq("id", id).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    if (!r) return null;
    const [{ data: q }, { data: e }, { data: o }] = await Promise.all([
      db.from("sourcing_quotes").select("*").eq("request_id", id).order("version"),
      db.from("sourcing_events").select("*").eq("request_id", id).order("created_at"),
      db.from("sourcing_offers").select("*").eq("request_id", id).eq("sourcer_id", auth.user?.id ?? "").maybeSingle(),
    ]);
    // deno-lint-ignore no-explicit-any
    const quotes = (q ?? []).map((x: any): SourcingQuoteRec => ({ id: x.id, requestId: x.request_id, version: x.version, proposedBy: x.proposed_by, proposerRole: x.proposer_role, goodsCostMinor: Number(x.goods_cost_minor), sourcerFeeMinor: Number(x.sourcer_fee_minor), deliveryFeeMinor: Number(x.delivery_fee_minor), platformFeeMinor: Number(x.platform_fee_minor), totalMinor: Number(x.goods_cost_minor) + Number(x.sourcer_fee_minor) + Number(x.delivery_fee_minor) + Number(x.platform_fee_minor) + Number(x.charges_minor ?? 0), note: x.note ?? null, createdAt: x.created_at, accepted: false }));
    // deno-lint-ignore no-explicit-any
    const events = (e ?? []).map((x: any): SourcingEventRec => ({ requestId: x.request_id, at: x.created_at, from: x.from_status, to: x.to_status, actorId: x.actor_id, reason: x.reason }));
    // deno-lint-ignore no-explicit-any
    const myOffer = o && o.status !== "queued" ? ({ requestId: o.request_id, sourcerId: o.sourcer_id, status: o.status, rank: o.rank, score: Number(o.score), offeredAt: o.offered_at, expiresAt: o.expires_at, rejectReason: o.reject_reason } as SourcingOfferRec) : null;
    const { data: vs } = await db.from("sourcing_verifications").select("*").eq("request_id", id).order("created_at");
    // deno-lint-ignore no-explicit-any
    const verifications = (vs ?? []).map((x: any): SourcingVerificationRec => ({ id: x.id, requestId: x.request_id, sourcerId: x.sourcer_id, targetItem: x.target_item, evidence: x.evidence ?? [], notes: x.notes ?? "", outcome: x.outcome, clientAck: x.client_ack, clientNote: x.client_note ?? null, createdAt: x.created_at, acknowledgedAt: x.acknowledged_at }));
    return { request: mapRequest(r), quotes, events, myOffer, verifications };
  },

  async create(input: CreateSourcingInput): Promise<{ requestId: string; sourcersMatched: number }> {
    if (!isProductionMode) return mockDb.createSourcingRequest(input);
    return invoke("create-sourcing-request", { category: input.category, productType: input.productType, quantity: input.quantity, unit: input.unit, attributes: input.attributes, marketId: input.marketId, location: input.location ?? null, country: "NG", currency: input.currency, maxBudget: input.maxBudget, requiredBy: input.requiredBy, bargainingMode: input.bargainingMode, instructions: input.instructions });
  },
  async respond(requestId: string, decision: "accept" | "reject", reason?: string): Promise<void> {
    if (!isProductionMode) { await mockDb.respondSourcingOffer(requestId, decision, reason); return; }
    await invoke("respond-sourcing-offer", { requestId, decision, reason });
  },
  async submitQuote(q: { requestId: string; goodsCostMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; note?: string }): Promise<void> {
    if (!isProductionMode) { await mockDb.submitSourcingQuote(q); return; }
    await invoke("submit-sourcing-quote", { ...q, platformFeeMinor: 0, chargesMinor: 0 });
  },
  async approveQuote(requestId: string, quoteId: string): Promise<void> {
    if (!isProductionMode) { await mockDb.approveSourcingQuote(requestId, quoteId); return; }
    await invoke("approve-sourcing-quote", { requestId, quoteId });
  },

  /** Sourcer-only steps after funding. They can never confirm receipt or settle. */
  async progress(requestId: string, action: SourcingAction, p: { sellerName?: string; amountMinor?: number; paymentMethod?: string; receiptNumber?: string; notes?: string; reason?: string; evidence?: EvidenceItem[]; sellerPhone?: string; sellerLocation?: string } = {}): Promise<void> {
    if (!isProductionMode) { await mockDb.sourcingProgress(requestId, action, p); return; }
    await invoke("sourcing-progress", { requestId, action, ...p });
  },
  /** Client-only: confirm receipt (settles) or open a dispute. */
  async confirmReceipt(requestId: string, opts: { dispute?: boolean; reason?: string } = {}): Promise<{ savingMinor: number }> {
    if (!isProductionMode) { const r = await mockDb.confirmSourcingReceipt(requestId, opts); return { savingMinor: r.savingMinor }; }
    const r = await invoke<{ savingMinor?: number }>("confirm-sourcing-receipt", { requestId, dispute: opts.dispute, reason: opts.reason });
    return { savingMinor: r.savingMinor ?? 0 };
  },

  // ---------------------------------------------------------------- evidence files
  /** Checks the file, then (production) uploads it to the private evidence bucket. Demo mode keeps the file's details only — never its contents. */
  async uploadEvidence(requestId: string, file: File, kind?: EvidenceKind, caption = ""): Promise<EvidenceItem> {
    const problem = evidenceFileProblem({ name: file.name, mime: file.type, sizeBytes: file.size }); if (problem) throw new RepositoryError(problem, "validation");
    const item: EvidenceItem = { kind: kind ?? kindForMime(file.type), caption, fileName: file.name, storagePath: null, mime: file.type, sizeBytes: file.size };
    if (!isProductionMode) return item;
    const path = `${requestId}/${crypto.randomUUID()}-${file.name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
    const { error } = await client().storage.from("sourcing-evidence").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new RepositoryError("The file couldn't be uploaded. Check your connection and try again.", "network");
    return { ...item, storagePath: path };
  },
  /** A short-lived link to view an uploaded file (null in demo mode, where only details are kept). */
  async evidenceUrl(path: string | null): Promise<string | null> {
    if (!isProductionMode || !path) return null;
    const { data } = await client().storage.from("sourcing-evidence").createSignedUrl(path, 300); return data?.signedUrl ?? null;
  },

  // ---------------------------------------------------------------- verification session
  async submitVerification(i: { requestId: string; targetItem: string; evidence: EvidenceItem[]; notes: string; outcome: VerificationOutcome }): Promise<void> {
    if (!isProductionMode) { await mockDb.submitSourcingVerification(i); return; }
    await invoke("sourcing-verification", { action: "submit", ...i });
  },
  async answerVerification(verificationId: string, ack: ClientAck, note?: string): Promise<void> {
    if (!isProductionMode) { await mockDb.answerSourcingVerification(verificationId, ack, note); return; }
    await invoke("sourcing-verification", { action: "answer", verificationId, ack, note });
  },

  // ---------------------------------------------------------------- messages + directory
  async listMessages(requestId: string): Promise<SourcingMessageRec[]> {
    if (!isProductionMode) return mockDb.listSourcingMessages(requestId);
    const db = client();
    const { data, error } = await db.from("sourcing_messages").select("id, request_id, sender_id, body, created_at").eq("request_id", requestId).order("created_at").limit(300);
    if (error) throw new RepositoryError(error.message, "network");
    const ids = [...new Set((data ?? []).map((m: { sender_id: string }) => m.sender_id))];
    const { data: names } = ids.length ? await db.from("profiles").select("id, display_name").in("id", ids) : { data: [] };
    const nameOf = new Map((names ?? []).map((n: { id: string; display_name: string | null }) => [n.id, n.display_name ?? "Member"]));
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((m: any): SourcingMessageRec => ({ id: m.id, requestId: m.request_id, senderId: m.sender_id, senderName: nameOf.get(m.sender_id) ?? "Member", body: m.body, createdAt: m.created_at }));
  },
  async sendMessage(requestId: string, body: string): Promise<void> {
    if (!isProductionMode) { await mockDb.sendSourcingMessage(requestId, body); return; }
    await invoke("send-sourcing-message", { requestId, body });
  },
  async listExternalSellers(): Promise<ExternalSellerRec[]> {
    if (!isProductionMode) return mockDb.listExternalSellers();
    const db = client(); const { data: auth } = await db.auth.getUser();
    const { data, error } = await db.from("external_sellers").select("*").eq("created_by", auth.user?.id ?? "").order("name");
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((x: any): ExternalSellerRec => ({ id: x.id, sourcerId: x.created_by, name: x.name, marketId: x.market_id, location: x.location, phone: x.phone }));
  },
};
