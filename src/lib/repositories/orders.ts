import { disputeRepository } from "./trust";
import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import type { Order, PaymentRail, VehicleMode, FeePayer } from "@/types/domain";
import * as mockDb from "@/lib/mock-db";
import type { SelectionMode } from "@/lib/contract";
import type { HandoverReport, ReceiptReport } from "@/lib/handover";
import { evidenceFileProblem, type EvidenceItem } from "@/lib/collaboration";
import type { DisputeEntry, DisputeRole } from "@/lib/disputes";
export interface DeliveryCandidate { agentId: string; name: string; rank: number; score: number; rating: number; completed: number; failed: number; activeWorkload: number }

export interface CreateOrderInput {
  sellerId: string; itemSummary: string; quantity: number; unitPrice: number;
  currency: string; deliveryDeadline: string; rail: PaymentRail;
}

/**
 * §12: components call these domain functions, never Supabase or mock-db directly. Reads go
 * straight to Postgres (RLS decides what's visible); every write goes through an Edge Function
 * so the state machine and authorization in §7/§11 are enforced server-side, never trusted
 * from React. In demo mode the same functions run against the in-memory mock-db.
 */
export const ordersRepository = {
  async listForBuyer(): Promise<Order[]> {
    if (!isProductionMode) return mockDb.listOrders();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("order_summaries").select("*").order("created_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map(fromRow);
  },

  async listForSeller(): Promise<Order[]> {
    if (!isProductionMode) return mockDb.listOrders();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("order_summaries").select("*").order("created_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map(fromRow);
  },

  /** Who could deliver this? Ranked, with the numbers behind it — for "seller selects", "buyer & seller agree" and "TES recommends". */
  async deliveryCandidates(orderId: string, deliveryMode: VehicleMode): Promise<DeliveryCandidate[]> {
    if (!isProductionMode) return mockDb.listDeliveryCandidates(orderId);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("recommend-delivery-agents", { body: { deliveryMode } });
    if (error) throw new RepositoryError(error.message, "business");
    return (data?.agents ?? []) as DeliveryCandidate[];
  },

  /** Seller (re)chooses the delivery agent for a funded order nobody has taken yet. */
  async selectDeliveryAgent(orderId: string, input: { mode: SelectionMode; agentId?: string | null }): Promise<void> {
    if (!isProductionMode) { await mockDb.selectDeliveryAgent(orderId, input); return; }
    await invokeOrderFn("select-delivery-agent", { orderId, mode: input.mode, selectedAgentId: input.agentId ?? null });
  },

  /** Buyer answers a proposed delivery agent. The job is offered only once both sides agree. */
  async agreeDeliveryAgent(orderId: string, agree: boolean): Promise<{ outcome: string }> {
    if (!isProductionMode) return mockDb.agreeDeliveryAgent(orderId, agree);
    return invokeOrderFn<{ outcome: string }>("agree-delivery-agent", { orderId, agree });
  },

  /** Orders where this person is the assigned delivery agent (RLS scopes the query to the caller in production). */
  async listForAgent(): Promise<Order[]> { return (await this.listForBuyer()).filter((o) => o.agentId != null); },

  async listRequests(): Promise<Order[]> {
    if (!isProductionMode) return mockDb.listRequests();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("order_summaries").select("*").eq("status", "SUBMITTED").is("terms_accepted_at", null).order("created_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map(fromRow);
  },

  async get(orderId: string): Promise<Order | null> {
    if (!isProductionMode) return mockDb.getOrder(orderId);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("order_summaries").select("*").eq("id", orderId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    if (!data) return null;
    const o = fromRow(data);
    const { data: x } = await supabase.from("order_extras").select("*").eq("order_id", orderId).maybeSingle();
    return x ? withExtras(o, x) : o;
  },

  async create(input: CreateOrderInput): Promise<Order> {
    if (!isProductionMode) {
      return mockDb.createOrder(input);
    }
    return invokeOrderFn<Order>("create-order", { ...input }, "order");
  },

  async accept(orderId: string): Promise<Order> {
    // Returns the accepted order so callers can show its item summary.
    if (!isProductionMode) return mockDb.acceptRequest(orderId);
    return invokeOrderFn<Order>("accept-order", { orderId }, "order");
  },

  async decline(orderId: string, reason: string): Promise<void> {
    if (!isProductionMode) { await mockDb.declineRequest(orderId, reason); return; }
    await invokeOrderFn("decline-order", { orderId, reason });
  },

  async markShipped(orderId: string): Promise<void> {
    if (!isProductionMode) { await mockDb.markShipped(orderId); return; }
    await invokeOrderFn("mark-order-shipped", { orderId });
  },

  /** Seller self-delivery only — with an assigned agent, the AGENT records the handover (recordHandover). */
  async markDelivered(orderId: string): Promise<void> {
    if (!isProductionMode) { await mockDb.markDelivered(orderId); return; }
    await invokeOrderFn("mark-order-delivered", { orderId });
  },

  /** Buyer receipt confirmation. Settles now, or starts the agreed 24h inspection window; calling again during the
   *  window releases early. `settled` tells the UI which of those just happened. */
  async confirmDelivery(orderId: string, report?: Partial<ReceiptReport>): Promise<{ settled: boolean }> {
    if (!isProductionMode) { const r = await mockDb.confirmDelivery(orderId, report); return { settled: r.settled }; }
    const r = await invokeOrderFn<{ settled: boolean }>("confirm-delivery", { orderId, method: "in_app", quantityConfirmed: report?.quantityReceived ?? undefined, condition: report?.condition, note: report?.note });
    return { settled: Boolean(r.settled) };
  },

  /** Before funding: agree to (or withdraw from) the 24-hour inspection period. ON only when BOTH sides agree. */
  async agreeInspection(orderId: string, agree: boolean): Promise<{ inspectionActive: boolean }> {
    if (!isProductionMode) return mockDb.agreeInspection(orderId, agree);
    return invokeOrderFn<{ inspectionActive: boolean }>("agree-inspection-period", { orderId, agree });
  },

  /** Buyer's share of the delivery fee (buyer_pays / split) — must be paid before the goods ship. */
  async payFeeShare(orderId: string, rail: PaymentRail): Promise<void> {
    if (!isProductionMode) { await mockDb.payFeeShare(orderId, rail); return; }
    await invokeOrderFn("pay-delivery-fee-share", { orderId, rail });
  },

  /** Delivery agent records the handover using the code the buyer reads out, with who received it, how many, signature,
   *  photos and location. Never settles anything. */
  async recordHandover(orderId: string, input: Partial<HandoverReport> & { otp: string }): Promise<void> {
    if (!isProductionMode) { await mockDb.recordHandover(orderId, input); return; }
    await invokeOrderFn("record-delivery-handover", { orderId, otp: input.otp, condition: input.condition ?? "unknown", quantityDelivered: input.quantityDelivered, recipientName: input.recipientName, note: input.note, signature: input.signature ?? null, evidence: input.evidence ?? [], location: input.location ?? null });
  },

  /** Photo for a handover. Checked, then (production) stored in the private delivery-evidence bucket. Demo keeps details only. */
  async uploadDeliveryPhoto(orderId: string, file: File, caption = ""): Promise<EvidenceItem> {
    if (!/^image\//.test(file.type)) throw new RepositoryError("Delivery evidence must be a photo.", "validation");
    const problem = evidenceFileProblem({ name: file.name, mime: file.type, sizeBytes: file.size }); if (problem) throw new RepositoryError(problem, "validation");
    const item: EvidenceItem = { kind: "photo", caption, fileName: file.name, storagePath: null, mime: file.type, sizeBytes: file.size };
    if (!isProductionMode) return item;
    if (!supabase) throw notConfiguredError("Supabase");
    const path = `${orderId}/${crypto.randomUUID()}-${file.name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from("delivery-evidence").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new RepositoryError("The photo couldn't be uploaded. Check your connection and try again.", "network");
    return { ...item, storagePath: path };
  },

  /** `subjectId` is an order id or a sourcing request id. */
  async listDisputeEntries(subjectId: string, kind: "order" | "sourcing" = "order"): Promise<DisputeEntry[]> {
    if (!isProductionMode) return mockDb.listDisputeEntries(subjectId);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("dispute_entries").select("*, profiles:author_id(display_name)").eq(kind === "order" ? "order_id" : "sourcing_request_id", subjectId).order("created_at");
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, orderId: r.order_id ?? "", sourcingRequestId: r.sourcing_request_id ?? null, authorId: r.author_id, authorName: r.profiles?.display_name ?? "Member", authorRole: r.author_role, kind: r.kind, body: r.body, evidence: r.evidence ?? [], askedOf: r.asked_of ?? null, createdAt: r.created_at }));
  },
  async addDisputeEntry(subjectId: string, input: { kind?: "statement" | "info_request"; body?: string; evidence?: EvidenceItem[]; askedOf?: DisputeRole | null }, subject: "order" | "sourcing" = "order"): Promise<void> {
    if (!isProductionMode) { await mockDb.addDisputeEntry(subjectId, input); return; }
    await invokeOrderFn("add-dispute-entry", subject === "order" ? { orderId: subjectId, ...input } : { requestId: subjectId, ...input });
  },

  /** The buyer's dispute freezes the order and opens a formal case. `parties` is only used by the demo build; production derives them in the database. */
  async openDispute(orderId: string, reason: string, extra?: { category?: string; requestedOutcome?: string; amountMinor?: number; currency?: string; parties?: { user_id: string; party_role: string; name: string }[] }): Promise<void> {
    if (!isProductionMode) {
      await mockDb.openDispute(orderId, reason);
      await disputeRepository.open({ subjectType: "order", subjectId: orderId, category: extra?.category ?? "other", description: reason, requested: extra?.requestedOutcome ?? "", amountMinor: extra?.amountMinor, currency: extra?.currency, parties: extra?.parties });
      return;
    }
    await invokeOrderFn("open-dispute", { orderId, reason, category: extra?.category, requestedOutcome: extra?.requestedOutcome });
  },

  /** docs/JOURNEYS.md Stage 3. Buyer deposits (SUBMITTED -> APPROVED), seller confirms
   *  (APPROVED -> FUNDED, triggers agent matching). Two distinct, visible steps — not implied
   *  by order creation the way the simpler buyer-direct-order path (create()) works. */
  async deposit(orderId: string, input: { deliveryCity: string; deliveryLat?: number; deliveryLng?: number; rail: PaymentRail; deliveryRequirements?: string }): Promise<{ distanceKm: number | null }> {
    if (!isProductionMode) {
      const order = await mockDb.depositFunds(orderId, input);
      return { distanceKm: order.distanceKm ?? null };
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("deposit-funds", { body: { orderId, deliveryCity: input.deliveryCity, deliveryLatitude: input.deliveryLat, deliveryLongitude: input.deliveryLng, rail: input.rail, deliveryRequirements: input.deliveryRequirements } });
    if (error) throw new RepositoryError(error.message, "business");
    return { distanceKm: data.distanceKm ?? null };
  },

  async confirmDeposit(orderId: string, input: { deliveryMode: VehicleMode; feePayer: FeePayer; readyAt?: string; selectionMode?: SelectionMode; selectedAgentId?: string | null; deliveryRequirements?: string; specialHandling?: string }): Promise<{ deliveryFee: number; agentsOffered: number }> {
    if (!isProductionMode) {
      const { agentsOffered, order } = await mockDb.confirmDeposit(orderId, input);
      return { deliveryFee: order.deliveryFee ?? 0, agentsOffered };
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("confirm-deposit", { body: { orderId, ...input } });
    if (error) throw new RepositoryError(error.message, "business");
    return { deliveryFee: data.deliveryFee, agentsOffered: data.agentsOffered };
  },
};

async function invokeOrderFn<T = unknown>(fn: string, body: Record<string, unknown>, unwrapKey?: string): Promise<T> {
  if (!supabase) throw notConfiguredError("Supabase");
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) throw new RepositoryError(error.message, "business");
  return (unwrapKey ? data[unwrapKey] : data) as T;
}

// deno-lint-ignore no-explicit-any
function fromRow(row: any): Order {
  return {
    id: row.id, buyerId: row.buyer_id, buyerName: row.buyer_name ?? "", sellerId: row.seller_id,
    sellerName: row.seller_name ?? "", agentId: row.agent_id, status: row.status, total: Number(row.total),
    currency: row.currency, deliveryDeadline: row.delivery_deadline, riskState: row.risk_state,
    itemSummary: row.item_summary, createdAt: row.created_at,
    deliveryCity: row.delivery_city ?? null, distanceKm: row.distance_km != null ? Number(row.distance_km) : null,
    estimatedMinutes: row.estimated_minutes ?? null, deliveryMode: row.delivery_mode ?? null, feePayer: row.fee_payer ?? null,
    deliveryFee: row.delivery_fee != null ? Number(row.delivery_fee) : null,
    platformCommissionAmount: row.platform_commission_amount != null ? Number(row.platform_commission_amount) : null,
    readyAt: row.ready_at ?? null,
    inspectionHours: row.inspection_hours ?? 24, inspectionEndsAt: row.inspection_ends_at ?? null, settlementReason: row.settlement_reason ?? null,
    dealCommissionPct: row.deal_commission_pct != null ? Number(row.deal_commission_pct) : undefined, termsAcceptedAt: row.terms_accepted_at ?? null, dealAgentId: row.deal_agent_id ?? null, platformCommissionPct: row.platform_commission_pct != null ? Number(row.platform_commission_pct) : undefined,
    inspectionBuyerAgreedAt: row.inspection_buyer_agreed_at ?? null, inspectionSellerAgreedAt: row.inspection_seller_agreed_at ?? null,
    receiptConfirmedAt: row.receipt_confirmed_at ?? null, feeSharePaidAt: row.fee_share_paid_at ?? null,
  };
}

/** Merge the quantity, delivery requirements and the two delivery reports (order_extras view, migration 0030) into an order. */
// deno-lint-ignore no-explicit-any
export function withExtras(o: Order, x: any): Order {
  const h = x.handover, r = x.receipt;
  return {
    ...o, quantity: x.quantity != null ? Number(x.quantity) : null, deliveryRequirements: x.delivery_requirements ?? null, specialHandling: x.special_handling ?? null,
    deliveryLat: x.delivery_latitude ?? null, deliveryLng: x.delivery_longitude ?? null,
    handoverReport: h ? { condition: h.condition, quantityDelivered: h.quantity_delivered != null ? Number(h.quantity_delivered) : null, recipientName: h.recipient_name ?? "", note: h.note ?? "", hasSignature: Boolean(h.has_signature), signature: h.signature_data ?? null, evidence: h.evidence ?? [], location: h.latitude != null && h.longitude != null ? { lat: Number(h.latitude), lng: Number(h.longitude), accuracyM: h.location_accuracy_m != null ? Number(h.location_accuracy_m) : null } : null, recordedAt: h.recorded_at } : null,
    receiptReport: r ? { quantityReceived: r.quantity_confirmed != null ? Number(r.quantity_confirmed) : null, condition: r.condition ?? "unknown", note: r.note ?? "", recordedAt: r.recorded_at } : null,
  };
}
