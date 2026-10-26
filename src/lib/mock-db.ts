import { MOCK_ORDERS, MOCK_INCOMING_REQUESTS, MOCK_DEALS, MOCK_PAYMENTS, MOCK_SELLERS, MOCK_SELLER_PICKUP } from "@/lib/mock-data";
import { haversineKm, estimateDelivery, computeDeliveryFee, DEFAULT_FEE_RULES, type FeeRule, type VehicleMode as CalcVehicleMode, type FeePayer as CalcFeePayer } from "@/lib/delivery/calc";
import { rankCandidates, type DispatchWeights } from "@/lib/dispatch";
import { DEFAULT_WEIGHTS } from "@/lib/dispatch-defaults";
import { toMinor, allocateDisputeResolution } from "@/lib/settlement";
import { planBatch, fundEscrowTransfers, settlementTransfers, refundTransfer, reserveTransfer, releaseReservationTransfer, reservationToEscrowTransfer, walletBalances, acct, reconcile, type LedgerEntry, type TransferInput, type WalletBalances } from "@/lib/ledger";
import { SEED_MARKETS, rankSourcers, resolveRequestMarket, DEFAULT_SOURCER_WEIGHTS, DEFAULT_CATEGORY_SCHEMAS, canTransition, allocateSourcing, allocateSourcingSettlement, allocateSourcingRefund, allocateSourcingDispute, getCategorySchema, validateCategoryAttributes, type SourcingStatus, type SourcerCandidate } from "@/lib/sourcing";
import { nextVerification, reviewProblem, validateSourcerProfile, validateSourcerWeights, validateCategorySchema, filterAudit, type VerificationStatus, type VerificationAction, type SourcerProfileInput, type AuditView } from "@/lib/governance";
import type { SourcerWeights, CategorySchema } from "@/lib/sourcing";
import { disputeEntryProblem, type DisputeEntry, type DisputeRole } from "@/lib/disputes";
import { handoverProblem, receiptProblem, orderQuantity, type HandoverReport, type ReceiptReport } from "@/lib/handover";
import { evidenceFileProblem, verificationSubmitProblem, ackEffect, ackProblem, purchaseEvidenceProblem, messageProblem, slidingWindow, RATE_LIMITS, type EvidenceItem, type VerificationOutcome, type ClientAck } from "@/lib/collaboration";
import { validatePayoutProfile, evaluateWithdrawal, maskAccount, type PayoutProfile, type PayoutProfileInput, type WithdrawalDecision } from "@/lib/withdrawal";
import { allocateContract, feeShares, feeShareStatus, isInspectionActive, recordInspectionAgreement, withdrawInspectionAgreement, decideOnReceipt, canRaiseDispute, evaluateRelease, planSelection, afterBuyerDecision, canReassign, type SelectionMode } from "@/lib/contract";
import { PERSONAS, personaByEmail, personaById, type AgentStats } from "@/lib/demo/personas";
import { requirePersona } from "@/lib/demo/identity";
import type { Order, Deal, DealStatus, PaymentIntent, PaymentRail, VehicleMode, FeePayer, AgentDeliveryProfile, DeliveryOffer, Role } from "@/types/domain";
import type { FeeRuleVersion, CommissionVersion } from "@/lib/repositories/admin";

/**
 * Demo "system of record" — the in-browser twin of Supabase + Edge Functions.
 *
 * What makes it multi-persona:
 *  - SHARED state: one JSON document in localStorage, so two tabs see the same orders, offers, money.
 *  - PER-TAB identity: each tab acts as one persona (lib/demo/identity.ts, sessionStorage).
 *  - ENFORCED identity: every command checks the caller against the order/deal exactly like the Edge
 *    Functions do (only the seller accepts, only the buyer deposits…). The UI hiding a button is not the gate.
 *  - ATOMIC commands: each exported function runs load → mutate → save in ONE synchronous step (the
 *    artificial latency happens BEFORE the load), so two tabs can't overwrite each other mid-command.
 */

type OfferStatus = "queued" | "offered" | "accepted" | "declined" | "expired";
interface Offer { orderId: string; agentId: string; status: OfferStatus; rank: number; score: number; offeredAt: string | null; expiresAt: string | null }
type CheckinStatus = "assigned" | "heading_to_seller" | "at_seller" | "picked_up" | "heading_to_buyer" | "at_buyer" | "delivered" | "issue";
interface Checkin { id: string; orderId: string; status: CheckinStatus; note: string | null; createdAt: string }
export interface DemoNotification { id: string; userId: string; eventType: string; title: string; body: string; readAt: string | null; createdAt: string; relatedOrderId: string | null; relatedDealId: string | null }
export type AgentCapability = "deal_broker" | "delivery";
interface AgentState { profile: AgentDeliveryProfile; stats: AgentStats; lastFailureAt: string | null; capabilities: AgentCapability[] }
export interface DemoConfig {
  fees: FeeRuleVersion[]; commission: CommissionVersion[]; weights: { id: string; weights: DispatchWeights; isActive: boolean; note: string | null; createdAt: string }[];
  /** Sourcer dispatch weights and the "Request a Sourcer" forms are admin-published, versioned, never edited in place. */
  sourcerWeights: { id: string; weights: SourcerWeights; isActive: boolean; note: string | null; createdAt: string }[];
  categories: { id: string; categoryId: string; schema: CategorySchema; isActive: boolean; note: string | null; createdAt: string }[];
}
/** A Sourcer's own profile. `verification` is changed ONLY by submitSourcerVerification (→ pending) and reviewSourcer (ops). */
export interface SourcerProfileRec {
  userId: string; displayName: string; categories: string[]; languages: string[]; handling: string[]; isAvailable: boolean;
  areas: SourcerProfileInput["areas"]; verification: VerificationStatus; verificationNote: string | null; submittedAt: string | null; reviewedAt: string | null; reviewedBy: string | null; applicationNote: string | null;
}
export interface AuditRec { id: string; at: string; actorId: string | null; actorName: string | null; action: string; entityType: string; entityId: string | null; summary: string }
interface Pickup { city: string; lat: number | null; lng: number | null }
interface DemoState {
  seq: number; orders: Order[]; deals: Deal[]; payments: PaymentIntent[]; checkins: Checkin[]; offers: Offer[];
  agents: Record<string, AgentState>; pickups: Record<string, Pickup>; notes: DemoNotification[]; config: DemoConfig;
  /** Real double-entry ledger (same pure module the Edge Functions use): balances are DERIVED, never edited. */
  ledger: LedgerEntry[]; payoutProfiles: PayoutProfile[];
  sourcing: { requests: SourcingRequestRec[]; offers: SourcingOfferRec[]; quotes: SourcingQuoteRec[]; events: SourcingEventRec[]; verifications: SourcingVerificationRec[]; messages: SourcingMessageRec[]; externalSellers: ExternalSellerRec[] };
  audit: AuditRec[]; sourcerProfiles: Record<string, SourcerProfileRec>;
  disputeEntries?: DisputeEntry[];
  accountRequests?: AccountRequestRec[]; accountStatus?: Record<string, string>; profileEdits?: Record<string, { name?: string; phone?: string; country?: string }>;
}

export interface AccountRequestRec { id: string; userId: string; userName: string; userEmail: string | null; role: Role; kind: "data_export" | "account_deletion"; status: "open" | "in_review" | "completed" | "declined"; reason: string | null; resolutionNote: string | null; createdAt: string; resolvedAt: string | null }
export interface SourcingRequestRec {
  id: string; clientId: string; clientName: string; clientRole: Role; sourcerId: string | null; sourcerName: string | null; status: SourcingStatus;
  category: string; productType: string; quantity: number; unit: string | null; attributes: Record<string, unknown>;
  marketId: string | null; marketName: string | null; locationText?: string | null; locationLat?: number | null; locationLng?: number | null; marketAutoResolved?: boolean; country: string; currency: string; budgetMinor: number; reservedMinor: number;
  requiredBy: string | null; bargainingMode: "sourcer" | "client" | "both"; instructions: string | null; createdAt: string; updatedAt: string;
  /** Frozen from the approved quote — settlement is computed from THESE, never from anything editable later. */
  quotedGoodsMinor: number; quotedSourcerFeeMinor: number; quotedDeliveryFeeMinor: number; quotedPlatformFeeMinor: number; escrowMinor: number;
  actualGoodsMinor: number | null; savingMinor: number | null; purchase: { sellerName: string; paymentMethod: string; receiptNumber: string | null; notes: string | null; evidence?: EvidenceItem[]; externalSellerId?: string | null } | null;
}
export interface SourcingVerificationRec { id: string; requestId: string; sourcerId: string; targetItem: string; evidence: EvidenceItem[]; notes: string; outcome: VerificationOutcome; clientAck: ClientAck | "pending"; clientNote: string | null; createdAt: string; acknowledgedAt: string | null }
export interface SourcingMessageRec { id: string; requestId: string; senderId: string; senderName: string; body: string; createdAt: string }
export interface ExternalSellerRec { id: string; sourcerId: string; name: string; marketId: string | null; location: string | null; phone: string | null }
export interface SourcingOfferRec { requestId: string; sourcerId: string; status: "queued" | "offered" | "accepted" | "rejected" | "expired" | "cancelled"; rank: number; score: number; offeredAt: string | null; expiresAt: string | null; rejectReason: string | null }
export interface SourcingQuoteRec { id: string; requestId: string; version: number; proposedBy: string; proposerRole: "sourcer" | "client"; goodsCostMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; platformFeeMinor: number; totalMinor: number; note: string | null; createdAt: string; accepted: boolean }
export interface SourcingEventRec { requestId: string; at: string; from: SourcingStatus | null; to: SourcingStatus; actorId: string | null; reason: string | null }

const KEY = "tes_demo_state_v5";
const VEHICLES: VehicleMode[] = ["bicycle", "bike", "car", "van", "truck"];
const nowIso = () => new Date().toISOString();

function seed(): DemoState {
  const t = nowIso();
  const agents: Record<string, AgentState> = {};
  for (const p of PERSONAS) if (p.agent) agents[p.id] = { profile: { vehicleType: p.agent.vehicleType, serviceCity: p.agent.serviceCity, serviceRadiusKm: p.agent.serviceRadiusKm, isAvailable: true }, stats: { ...p.agent.stats }, lastFailureAt: null, capabilities: ["deal_broker", "delivery"] };
  const pickups: Record<string, Pickup> = {};
  for (const [id, p] of Object.entries(MOCK_SELLER_PICKUP)) pickups[id] = { city: p.city, lat: p.lat, lng: p.lng };
  const orders: Order[] = JSON.parse(JSON.stringify([...MOCK_ORDERS, ...MOCK_INCOMING_REQUESTS]));
  const sourcerProfiles: Record<string, SourcerProfileRec> = {};
  for (const p of PERSONAS) if (p.sourcer) sourcerProfiles[p.id] = { userId: p.id, displayName: p.name, categories: [...p.sourcer.categories], languages: [...p.sourcer.languages], handling: [...p.sourcer.handling], isAvailable: true, areas: p.sourcer.areas.map((a) => ({ ...a })), verification: p.sourcer.verification, verificationNote: null, submittedAt: p.sourcer.verification === "pending" ? t : null, reviewedAt: null, reviewedBy: null, applicationNote: p.sourcer.verification === "pending" ? "Registered stall at Wuse Market; references available." : null };
  let ledger: LedgerEntry[] = [];
  for (const o of orders) {
    if (!["FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK", "DELIVERED_PENDING_REVIEW", "DISPUTED"].includes(o.status)) continue;
    ledger = [...ledger, ...planBatch(ledger, fundEscrowTransfers({ orderId: o.id, amountMinor: toMinor(o.total), currency: o.currency, rail: "bank_transfer", key: `deposit:${o.id}` })).entries];
  }
  return {
    seq: 2200, ledger, payoutProfiles: [], sourcing: { requests: [], offers: [], quotes: [], events: [], verifications: [], messages: [], externalSellers: [] }, audit: [], sourcerProfiles,
    orders,
    deals: JSON.parse(JSON.stringify(MOCK_DEALS)),
    payments: JSON.parse(JSON.stringify(MOCK_PAYMENTS)),
    checkins: [
      { id: "chk_1", orderId: "ord_1041", status: "assigned", note: null, createdAt: "2026-09-27T08:00:00Z" },
      { id: "chk_2", orderId: "ord_1041", status: "heading_to_seller", note: null, createdAt: "2026-09-27T08:15:00Z" },
      { id: "chk_3", orderId: "ord_1041", status: "at_seller", note: "Confirming crate count", createdAt: "2026-09-27T09:50:00Z" },
    ],
    offers: [], agents, pickups, notes: [],
    config: {
      fees: VEHICLES.map((v) => ({ id: `fee_${v}_0`, vehicle: v, ...DEFAULT_FEE_RULES[v], isActive: true, note: "Initial default", createdAt: t })),
      commission: [{ id: "com_0", pct: 5, isActive: true, note: "Initial default", createdAt: t }],
      weights: [{ id: "dw_0", weights: DEFAULT_WEIGHTS, isActive: true, note: "Initial default", createdAt: t }],
      sourcerWeights: [{ id: "sw_0", weights: DEFAULT_SOURCER_WEIGHTS, isActive: true, note: "Initial default", createdAt: t }],
      categories: DEFAULT_CATEGORY_SCHEMAS.map((c) => ({ id: `cat_${c.id}_0`, categoryId: c.id, schema: JSON.parse(JSON.stringify(c)) as CategorySchema, isActive: true, note: "Initial default", createdAt: t })),
    },
  };
}

let S: DemoState = seed();
function load(): DemoState {
  try { const raw = localStorage.getItem(KEY); if (raw) { const st = JSON.parse(raw) as DemoState; st.sourcing.verifications ??= []; st.sourcing.messages ??= []; st.sourcing.externalSellers ??= []; st.disputeEntries ??= []; st.accountRequests ??= []; st.accountStatus ??= {}; st.profileEdits ??= {}; return st; } } catch { /* corrupt or unavailable: fall through to a fresh seed */ }
  const fresh = seed();
  try { localStorage.setItem(KEY, JSON.stringify(fresh)); } catch { /* private mode: state stays per-tab */ }
  return fresh;
}

const wait = () => new Promise((r) => setTimeout(r, 160));
/** Wrap a SYNCHRONOUS command: delay first, then load → run → save. All-or-nothing: if the command throws, NOTHING it did is kept. */
function sync<A extends unknown[], R>(fn: (...a: A) => R) {
  return async (...a: A): Promise<R> => {
    await wait();
    S = load();
    const before = JSON.stringify(S);
    let result: R;
    try { result = fn(...a); }
    catch (e) { S = JSON.parse(before) as DemoState; throw e; }   // roll back any partial change
    const after = JSON.stringify(S);
    if (after !== before) { try { localStorage.setItem(KEY, after); } catch { /* ignore */ } }
    return result;
  };
}

/** Other tabs changed the shared store → caller should refetch. (Same-tab changes already invalidate via mutations.) */
export function onDemoChange(cb: () => void): () => void {
  const h = (e: StorageEvent) => { if (e.key === KEY) cb(); };
  window.addEventListener("storage", h);
  return () => window.removeEventListener("storage", h);
}
export function resetDemo() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } S = seed(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* ignore */ } }

// ---- helpers ----------------------------------------------------------------------------------
const me = () => requirePersona();
const fail = (m: string): never => { throw new Error(m); };
const nextId = (p: string) => `${p}_${S.seq++}`;
const visible = (o: Order, id: string) => [o.buyerId, o.sellerId, o.agentId, o.dealAgentId].includes(id);
/** The handover code is a secret between the buyer and the person standing in front of them — never shown to anyone else. */
const view = (o: Order, id: string): Order => (o.handoverOtp && o.buyerId !== id ? { ...o, handoverOtp: null } : o);
const orderOr404 = (id: string) => S.orders.find((o) => o.id === id) ?? fail("Order not found.");
const activeWeights = () => S.config.weights.find((w) => w.isActive)?.weights ?? DEFAULT_WEIGHTS;
const activeSourcerWeights = (): SourcerWeights => S.config.sourcerWeights?.find((w) => w.isActive)?.weights ?? DEFAULT_SOURCER_WEIGHTS;
const activeCategories = (): CategorySchema[] => { const a = (S.config.categories ?? []).filter((c) => c.isActive).map((c) => c.schema); return a.length ? a : DEFAULT_CATEGORY_SCHEMAS; };
/** Append-only audit trail (spec §51). Same shape the database's audit_log rows are mapped to. */
function audit(action: string, entityType: string, entityId: string | null, summary: string, actor: { id: string; name: string } | null = (() => { try { const p = me(); return { id: p.id, name: p.name }; } catch { return null; } })()) {
  S.audit.unshift({ id: crypto.randomUUID(), at: nowIso(), actorId: actor?.id ?? null, actorName: actor?.name ?? null, action, entityType, entityId, summary });
  if (S.audit.length > 500) S.audit.length = 500;
}
const activeCommissionPct = () => S.config.commission.find((c) => c.isActive)?.pct ?? 5;
const activeFee = (v: VehicleMode): FeeRule => { const r = S.config.fees.find((f) => f.vehicle === v && f.isActive); return r ? { baseFee: r.baseFee, perKmRate: r.perKmRate, crossCityMultiplier: r.crossCityMultiplier } : DEFAULT_FEE_RULES[v as CalcVehicleMode]; };
function note(userId: string | null | undefined, eventType: string, title: string, body: string, ref: { orderId?: string; dealId?: string } = {}) {
  if (!userId) return;
  S.notes.unshift({ id: crypto.randomUUID(), userId, eventType, title, body, readAt: null, createdAt: nowIso(), relatedOrderId: ref.orderId ?? null, relatedDealId: ref.dealId ?? null });
}
const fmt = (minor: number, ccy: string) => `${ccy} ${(minor / 100).toLocaleString()}`;

// ---- lazy "scheduler" (demo has no cron): inspection windows + offer expiry ---------------------
function activateOffer(o: Offer, order: Order) {
  const timeout = activeWeights().offerTimeoutMinutes;
  o.status = "offered"; o.offeredAt = nowIso(); o.expiresAt = new Date(Date.now() + timeout * 60_000).toISOString();
  const a = S.agents[o.agentId]; if (a) a.stats.totalOffered++;
  note(o.agentId, "new_lead", "Delivery job available", `${order.itemSummary} — respond within ${timeout} min.`, { orderId: order.id });
}
function advanceDispatch(orderId: string): boolean {
  const order = orderOr404(orderId);
  const next = S.offers.filter((o) => o.orderId === orderId && o.status === "queued").sort((a, b) => a.rank - b.rank)[0];
  if (!next) { note(order.sellerId, "delivery_exception", "No transporter available", `${order.itemSummary}: every matching transporter declined or timed out.`, { orderId }); return false; }
  activateOffer(next, order);
  return true;
}
type SettleReason = "receipt_confirmed" | "buyer_agreed" | "window_expired";
function post(transfers: TransferInput[]) { S.ledger.push(...planBatch(S.ledger, transfers).entries); }
function settleDemoOrder(order: Order, reason: SettleReason) {
  const fee = toMinor(order.deliveryFee ?? 0);
  const payer = (order.feePayer ?? "seller_pays") as FeePayer;
  if (feeShareStatus({ feeMinor: fee, payer, paidAt: order.feeSharePaidAt ?? null }).status === "unpaid") fail("The buyer's share of the delivery fee has not been paid, so this order can't be settled.");
  const deal = S.deals.find((d) => d.orderId === order.id);
  const alloc = allocateContract({
    dealValueMinor: toMinor(order.total), deliveryFeeMinor: fee, feePayer: payer, platformBps: Math.round((order.platformCommissionPct ?? 5) * 100),
    dealAgentBps: Math.round((deal?.commissionPct ?? 0) * 100), hasDealAgent: Boolean(order.dealAgentId), hasDeliveryAgent: Boolean(order.agentId),
  });
  // Money first (atomic: throws before ANY state changes if escrow can't cover it), then the status.
  post(settlementTransfers({ escrowRef: order.id, allocation: alloc, payees: { seller: order.sellerId, delivery_agent: order.agentId, deal_agent: order.dealAgentId }, currency: order.currency, settlementId: order.id, orderId: order.id }));
  order.status = "SETTLED"; order.settlementReason = reason;
  const pay = S.payments.find((p) => p.orderId === order.id && (p.status === "processing" || p.status === "pending"));
  if (pay) pay.status = "settled";
  else S.payments.unshift({ id: crypto.randomUUID(), orderId: order.id, amount: order.total, currency: order.currency, rail: "bank_transfer", status: "settled", createdAt: nowIso() });
  if (order.agentId && S.agents[order.agentId]) S.agents[order.agentId]!.stats.totalCompleted++;
  const amt = (role: string) => alloc.lines.find((l) => l.role === role)?.amountMinor ?? 0;
  note(order.sellerId, "payment_settled", "Funds released", `${order.itemSummary}: ${fmt(amt("seller"), order.currency)} is now in your TES balance.`, { orderId: order.id });
  if (order.agentId) note(order.agentId, "payment_settled", "Delivery completed", `${order.itemSummary}: ${fmt(amt("delivery_agent"), order.currency)} delivery fee added to your balance.`, { orderId: order.id });
  if (order.dealAgentId && amt("deal_agent") > 0) note(order.dealAgentId, "payment_settled", "Commission allocated", `${order.itemSummary}: ${fmt(amt("deal_agent"), order.currency)} commission added to your balance.`, { orderId: order.id });
  note(order.buyerId, "payment_settled", "Order settled", "Funds have been released under the agreed contract terms.", { orderId: order.id });
}
function sweep() {
  const now = Date.now();
  for (const off of S.sourcing.offers) {
    if (off.status !== "offered" || !off.expiresAt || now < new Date(off.expiresAt).getTime()) continue;
    off.status = "expired";
    const r = S.sourcing.requests.find((x) => x.id === off.requestId);
    if (r?.status === "SOURCER_OFFERED") { sTransition(r, "MATCHING", null, "The Sourcer didn't respond in time."); offerNextSourcer(r); }
  }
  for (const o of S.orders) {
    if (o.status !== "DELIVERED_PENDING_REVIEW" || !o.receiptConfirmedAt || !o.inspectionEndsAt) continue;
    const reason = evaluateRelease({ status: o.status, receiptConfirmedAt: new Date(o.receiptConfirmedAt), inspectionActive: isInspectionActive({ buyerAgreedAt: o.inspectionBuyerAgreedAt ?? null, sellerAgreedAt: o.inspectionSellerAgreedAt ?? null }), inspectionEndsAt: new Date(o.inspectionEndsAt), buyerReleasedEarly: false, now: new Date(now) });
    if (reason === "window_expired") settleDemoOrder(o, "window_expired");
  }
  for (const off of S.offers) {
    if (off.status === "offered" && off.expiresAt && now >= new Date(off.expiresAt).getTime()) {
      off.status = "expired"; const a = S.agents[off.agentId]; if (a) a.stats.totalExpired++;
      if (S.orders.find((o) => o.id === off.orderId)?.status === "FUNDED") advanceDispatch(off.orderId);
    }
  }
}

// ---- reads (scoped to who is asking) -----------------------------------------------------------
export const listOrders = sync((): Order[] => { sweep(); const id = me().id; return S.orders.filter((o) => visible(o, id)).map((o) => view(o, id)); });
export const getOrder = sync((orderId: string): Order | null => { sweep(); const o = S.orders.find((x) => x.id === orderId); return o && visible(o, me().id) ? view(o, me().id) : null; });
export const listRequests = sync((): Order[] => { const id = me().id; return S.orders.filter((o) => o.sellerId === id && o.status === "SUBMITTED" && !o.termsAcceptedAt); });
export const listDeals = sync((): Deal[] => { const id = me().id; return S.deals.filter((d) => [d.buyerId, d.sellerId, d.agentId].includes(id)); });
export const getDeal = sync((dealId: string): Deal | null => { const d = S.deals.find((x) => x.id === dealId); return d && [d.buyerId, d.sellerId, d.agentId].includes(me().id) ? d : null; });
export const listPayments = sync((): PaymentIntent[] => { const id = me().id; return S.payments.filter((p) => { const o = S.orders.find((x) => x.id === p.orderId); return o ? visible(o, id) : false; }); });
export const listDisputedOrders = sync((): Order[] => S.orders.filter((o) => o.status === "DISPUTED"));

// ---- notifications -----------------------------------------------------------------------------
export const listNotifications = sync((): DemoNotification[] => S.notes.filter((n) => n.userId === me().id).slice(0, 50));
export const markNotificationsRead = sync((ids: string[]) => { const id = me().id; for (const n of S.notes) if (n.userId === id && ids.includes(n.id) && !n.readAt) n.readAt = nowIso(); });

// ---- orders ------------------------------------------------------------------------------------
export interface CreateOrderInput { sellerId: string; itemSummary: string; quantity: number; unitPrice: number; currency: string; deliveryDeadline: string; rail: PaymentRail }

export const createOrder = sync((input: CreateOrderInput): Order => {
  const buyer = me(); if (buyer.role !== "buyer") fail("Only buyers can place orders.");
  const seller = MOCK_SELLERS.find((s) => s.id === input.sellerId) ?? fail("Select a seller before submitting the order.");
  if (!input.itemSummary.trim()) fail("Describe what you're ordering.");
  if (!(input.quantity > 0)) fail("Quantity must be greater than zero.");
  if (!(input.unitPrice > 0)) fail("Unit price must be greater than zero.");
  const order: Order = {
    id: nextId("ord"), buyerId: buyer.id, buyerName: buyer.name, sellerId: seller.id, sellerName: seller.name, agentId: null, status: "SUBMITTED",
    total: input.quantity * input.unitPrice, currency: input.currency, deliveryDeadline: input.deliveryDeadline || null, riskState: "normal",
    itemSummary: `${input.itemSummary} — ${input.quantity} units`, quantity: input.quantity, createdAt: nowIso().slice(0, 10),
    termsAcceptedAt: null, platformCommissionPct: activeCommissionPct(), inspectionHours: 24,
  };
  S.orders.unshift(order);
  note(seller.id, "new_lead", "New order request", `${buyer.name}: ${order.itemSummary}`, { orderId: order.id });
  return order;
});

/** accept-order: the seller accepts the TERMS. Money has not moved — the order stays SUBMITTED until the buyer deposits. */
export const acceptRequest = sync((orderId: string): Order => {
  const order = orderOr404(orderId);
  if (order.sellerId !== me().id) fail("You don't have permission to accept this order.");
  if (order.status !== "SUBMITTED") fail("This request has already been actioned.");
  if (order.termsAcceptedAt) fail("You've already accepted this order — waiting for the buyer's deposit.");
  order.termsAcceptedAt = nowIso();
  note(order.buyerId, "order_status_change", "Order accepted — deposit to lock it in", `${order.sellerName} accepted ${order.itemSummary}. Deposit now so they can ship.`, { orderId });
  return order;
});

export const declineRequest = sync((orderId: string, reason: string): void => {
  if (!reason.trim()) fail("A reason is required to decline a request.");
  const order = orderOr404(orderId);
  if (order.sellerId !== me().id) fail("You don't have permission to decline this order.");
  if (order.status !== "SUBMITTED") fail("This request has already been actioned.");
  order.status = "REJECTED";
  note(order.buyerId, "order_status_change", "Order declined", `${order.sellerName} declined ${order.itemSummary}: ${reason}`, { orderId });
});

/** Either party agrees to (or withdraws from) the 24-hour inspection period. ON only when BOTH agreed, and only before funding. */
export const agreeInspection = sync((orderId: string, agree: boolean): { inspectionActive: boolean } => {
  const order = orderOr404(orderId); const id = me().id;
  const party = order.buyerId === id ? "buyer" : order.sellerId === id ? "seller" : null;
  if (!party) fail("Only the buyer or the seller can agree to inspection terms.");
  const cur = { buyerAgreedAt: order.inspectionBuyerAgreedAt ?? null, sellerAgreedAt: order.inspectionSellerAgreedAt ?? null };
  const next = agree ? recordInspectionAgreement(cur, party!, order.status, new Date()) : withdrawInspectionAgreement(cur, party!, order.status);
  order.inspectionBuyerAgreedAt = next.buyerAgreedAt; order.inspectionSellerAgreedAt = next.sellerAgreedAt;
  const other = party === "buyer" ? order.sellerId : order.buyerId;
  note(other, "order_status_change", agree ? "Inspection period proposed" : "Inspection agreement withdrawn", agree ? (isInspectionActive(next) ? "Both of you agreed: funds will be held 24 hours after the buyer confirms receipt." : `${order.itemSummary}: the other party wants a 24-hour inspection period — agree if you accept.`) : `${order.itemSummary}: inspection is off unless both agree.`, { orderId });
  return { inspectionActive: isInspectionActive(next) };
});

/** Buyer pays their share of the delivery fee into escrow (buyer_pays / split) — required before the goods ship. Idempotent. */
export const payFeeShare = sync((orderId: string, rail: PaymentRail): { alreadyPaid: boolean } => {
  const order = orderOr404(orderId);
  if (order.buyerId !== me().id) fail("Only the buyer pays the buyer's share.");
  if (!["FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK"].includes(order.status)) fail(`This order is ${order.status}; the delivery fee share can't be paid now.`);
  const fee = toMinor(order.deliveryFee ?? 0);
  const s = feeShareStatus({ feeMinor: fee, payer: (order.feePayer ?? "seller_pays") as FeePayer, paidAt: order.feeSharePaidAt ?? null });
  if (s.status === "not_required") fail("You don't owe any part of the delivery fee on this order.");
  if (s.status === "paid") return { alreadyPaid: true };
  post(fundEscrowTransfers({ orderId, amountMinor: s.dueMinor, currency: order.currency, rail, key: `feeshare:${orderId}` }));
  order.feeSharePaidAt = nowIso();
  S.payments.unshift({ id: crypto.randomUUID(), orderId, amount: s.dueMinor / 100, currency: order.currency, rail, status: "processing", createdAt: nowIso() });
  note(order.sellerId, "payment_settled", "Delivery fee share paid", `${order.itemSummary}: the buyer paid their share — the goods can ship.`, { orderId });
  return { alreadyPaid: false };
});

export const depositFunds = sync((orderId: string, input: { deliveryCity: string; deliveryLat?: number; deliveryLng?: number; rail: PaymentRail; deliveryRequirements?: string }): Order => {
  const order = orderOr404(orderId);
  if (order.buyerId !== me().id) fail("You don't have permission to deposit on this order.");
  if (order.status !== "SUBMITTED") fail(`This order is ${order.status}, not awaiting deposit.`);
  if (!order.termsAcceptedAt) fail("The seller hasn't accepted this order yet — deposit once they do.");
  let distanceKm: number | null = null;
  const pickup = S.pickups[order.sellerId];
  if (pickup?.lat != null && pickup.lng != null && input.deliveryLat != null && input.deliveryLng != null) {
    distanceKm = Math.round(haversineKm(pickup.lat, pickup.lng, input.deliveryLat, input.deliveryLng) * 10) / 10;
  }
  if ((input.deliveryRequirements?.length ?? 0) > 500) fail("Keep the delivery instructions under 500 characters.");
  order.status = "APPROVED"; order.deliveryCity = input.deliveryCity; order.distanceKm = distanceKm; order.deliveryRequirements = input.deliveryRequirements?.trim() || null; order.deliveryLat = input.deliveryLat ?? null; order.deliveryLng = input.deliveryLng ?? null;
  const existing = S.payments.find((p) => p.orderId === order.id && p.status === "pending");
  if (existing) { existing.status = "processing"; existing.rail = input.rail; }
  else S.payments.unshift({ id: crypto.randomUUID(), orderId: order.id, amount: order.total, currency: order.currency, rail: input.rail, status: "processing", createdAt: nowIso() });
  post(fundEscrowTransfers({ orderId: order.id, amountMinor: toMinor(order.total), currency: order.currency, rail: input.rail, key: `deposit:${order.id}` }));
  note(order.sellerId, "payment_settled", "Buyer has deposited funds", `${order.itemSummary}: confirm the deposit to activate the order.`, { orderId });
  return order;
});

/** Seller confirms the deposit → FUNDED, fee/ETA from the ADMIN-published rule, then ranked dispatch. */
export const confirmDeposit = sync((orderId: string, input: { deliveryMode: VehicleMode; feePayer: FeePayer; readyAt?: string; selectionMode?: SelectionMode; selectedAgentId?: string | null }): { order: Order; agentsOffered: number } => {
  const order = orderOr404(orderId);
  if (order.sellerId !== me().id) fail("You don't have permission to confirm this order.");
  if (order.status !== "APPROVED") fail(`This order is ${order.status} — no deposit awaiting confirmation.`);
  let estimatedMinutes: number | null = null;
  if (order.distanceKm != null) estimatedMinutes = estimateDelivery(order.distanceKm, input.deliveryMode as CalcVehicleMode).estimatedMinutes;
  const fee = computeDeliveryFee({ distanceKm: order.distanceKm ?? 0, rule: activeFee(input.deliveryMode), payer: input.feePayer as CalcFeePayer, orderValue: order.total, commissionPct: order.platformCommissionPct ?? 5 });
  order.status = "FUNDED"; order.deliveryMode = input.deliveryMode; order.feePayer = input.feePayer; order.readyAt = input.readyAt ?? null;
  order.deliveryFee = fee.deliveryFee; order.platformCommissionAmount = fee.platformCommission; order.estimatedMinutes = estimatedMinutes;
  note(order.buyerId, "order_status_change", "Contract set", `${order.itemSummary}: deposit confirmed, looking for a transporter now.`, { orderId });

  const pickup = S.pickups[order.sellerId];
  const sel = applyDemoSelection(order, { mode: input.selectionMode ?? "tes_auto", selectedAgentId: input.selectedAgentId });
  const offered = sel.outcome === "nobody" ? 0 : sel.candidates;
  if (sel.outcome === "nobody") note(order.sellerId, "delivery_exception", "No transporter available", `${order.itemSummary}: no available ${input.deliveryMode} agent in ${pickup?.city ?? "your pickup city"}. Set a pickup location in Settings if it's missing.`, { orderId });
  return { order, agentsOffered: offered };
});

// ---- delivery-agent selection (four modes) -------------------------------------------------------
/** Eligible = available, right vehicle, serves the seller's pickup city, and has the delivery capability. Best-first, with the numbers. */
function rankDemoAgents(order: Order) {
  const pickup = S.pickups[order.sellerId]; if (!pickup || !order.deliveryMode) return [];
  const cands = Object.entries(S.agents).filter(([, a]) => a.profile.isAvailable && a.capabilities.includes("delivery") && a.profile.vehicleType === order.deliveryMode && a.profile.serviceCity === pickup.city);
  const stats = cands.map(([agentId, a]) => ({ agentId, isAvailable: true, serviceAreaMatches: true, categoryMatches: true, ...a.stats, activeWorkload: S.orders.filter((o) => o.agentId === agentId && (o.status === "IN_FULFILLMENT" || o.status === "SHIPPED")).length, lastFailureAt: a.lastFailureAt }));
  return rankCandidates(stats, activeWeights()).map((r) => ({ ...r, name: personaById(r.agentId)?.name ?? "Transporter" }));
}
function offerToAgent(order: Order, agentId: string) {
  S.offers = S.offers.filter((o) => o.orderId !== order.id || (o.status !== "queued" && o.status !== "offered"));
  const o: Offer = { orderId: order.id, agentId, status: "queued", rank: 1, score: 0, offeredAt: null, expiresAt: null };
  S.offers.push(o); activateOffer(o, order);
}
function applyDemoSelection(order: Order, o: { mode: SelectionMode; selectedAgentId?: string | null }): { outcome: "auto" | "offered" | "awaiting_buyer" | "nobody"; candidates: number } {
  const ranked = rankDemoAgents(order);
  const plan = planSelection({ mode: o.mode, selectedAgentId: o.selectedAgentId, eligibleIds: ranked.map((r) => r.agentId) });
  if (plan.action === "error") return fail(plan.message);
  const clear = { selectedDeliveryAgentId: null, selectedDeliveryAgentName: null, deliveryAgentAgreedBySeller: false, deliveryAgentAgreedByBuyer: false };
  if (plan.action === "auto") {
    Object.assign(order, { deliverySelectionMode: o.mode === "tes_recommended" ? "tes_recommended" : "tes_auto", ...clear });
    if (ranked.length === 0) return { outcome: "nobody", candidates: 0 };
    S.offers = S.offers.filter((x) => x.orderId !== order.id);
    for (const r of ranked) S.offers.push({ orderId: order.id, agentId: r.agentId, status: "queued", rank: r.rank, score: r.score, offeredAt: null, expiresAt: null });
    activateOffer(S.offers.find((x) => x.orderId === order.id && x.rank === 1)!, order);
    return { outcome: "auto", candidates: ranked.length };
  }
  const agentName = personaById(plan.agentId)?.name ?? "Transporter";
  Object.assign(order, { deliverySelectionMode: o.mode, selectedDeliveryAgentId: plan.agentId, selectedDeliveryAgentName: agentName, deliveryAgentAgreedBySeller: true, deliveryAgentAgreedByBuyer: o.mode !== "buyer_seller_agree" });
  if (plan.action === "await_buyer_agreement") {
    note(order.buyerId, "order_status_change", "Agree on a transporter", `${order.itemSummary}: the seller proposed ${agentName}. Open the order to agree or decline — the job is only offered once you both agree.`, { orderId: order.id });
    return { outcome: "awaiting_buyer", candidates: ranked.length };
  }
  offerToAgent(order, plan.agentId);
  return { outcome: "offered", candidates: ranked.length };
}
/** Seller: who could take this delivery? (Used by "seller selects", "buyer & seller agree" and "TES recommends".) */
export const listDeliveryCandidates = sync((orderId: string): { agentId: string; name: string; rank: number; score: number; rating: number; completed: number; failed: number; activeWorkload: number }[] => {
  const order = orderOr404(orderId); if (order.sellerId !== me().id) fail("Only the seller can choose the transporter.");
  return rankDemoAgents(order).map((r) => ({ agentId: r.agentId, name: r.name, rank: r.rank, score: r.score, rating: r.rating, completed: r.totalCompleted, failed: r.totalFailed, activeWorkload: r.activeWorkload }));
});
/** Seller (re)chooses an agent for a FUNDED order nobody has taken yet. */
export const selectDeliveryAgent = sync((orderId: string, input: { mode: SelectionMode; agentId?: string | null }): { outcome: string } => {
  sweep(); const order = orderOr404(orderId); if (order.sellerId !== me().id) fail("Only the seller can choose the transporter.");
  const gate = canReassign({ status: order.status, hasAgent: Boolean(order.agentId), liveOfferExists: S.offers.some((o) => o.orderId === orderId && o.status === "offered") });
  if (!gate.ok) fail(gate.reason!);
  return { outcome: applyDemoSelection(order, { mode: input.mode, selectedAgentId: input.agentId }).outcome };
});
/** Buyer answers a proposed agent. The job is offered only when BOTH agreed. */
export const agreeDeliveryAgent = sync((orderId: string, agree: boolean): { outcome: "offered" | "declined" } => {
  const order = orderOr404(orderId); if (order.buyerId !== me().id) fail("Only the buyer can answer this.");
  if (order.status !== "FUNDED" || order.deliverySelectionMode !== "buyer_seller_agree" || !order.selectedDeliveryAgentId) fail("There's no transporter waiting for your agreement.");
  if (order.deliveryAgentAgreedByBuyer) fail("You've already agreed to this transporter.");
  if (afterBuyerDecision({ buyerAgrees: agree, sellerAgreed: Boolean(order.deliveryAgentAgreedBySeller) }) === "back_to_seller") {
    Object.assign(order, { selectedDeliveryAgentId: null, selectedDeliveryAgentName: null, deliveryAgentAgreedBySeller: false, deliveryAgentAgreedByBuyer: false });
    note(order.sellerId, "order_status_change", "Buyer declined the transporter", `${order.itemSummary}: choose another agent, or let TES assign one.`, { orderId });
    return { outcome: "declined" };
  }
  order.deliveryAgentAgreedByBuyer = true; offerToAgent(order, order.selectedDeliveryAgentId!);
  note(order.sellerId, "order_status_change", "Buyer agreed", `${order.itemSummary}: ${order.selectedDeliveryAgentName} has been offered the job.`, { orderId });
  return { outcome: "offered" };
});

// ---- agent capabilities (deal broker / delivery) -------------------------------------------------
export const getAgentCapabilities = sync((): AgentCapability[] => (S.agents[me().id] ?? fail("Only agents have capabilities.")).capabilities);
export const setAgentCapabilities = sync((caps: AgentCapability[]): AgentCapability[] => {
  const a = S.agents[me().id] ?? fail("Only agents have capabilities.");
  const next = [...new Set(caps)].filter((c) => c === "deal_broker" || c === "delivery");
  if (next.length === 0) fail("An agent needs at least one capability.");
  a.capabilities = next; return a.capabilities;
});

// ---- delivery (agent side) ---------------------------------------------------------------------
export const getAgentDeliveryProfile = sync((): AgentDeliveryProfile => (S.agents[me().id] ?? fail("Only transporters have a delivery profile.")).profile);
export const updateAgentDeliveryProfile = sync((patch: Partial<AgentDeliveryProfile>): AgentDeliveryProfile => {
  const a = S.agents[me().id] ?? fail("Only transporters have a delivery profile.");
  a.profile = { ...a.profile, ...patch }; return a.profile;
});

export const listDeliveryOffers = sync((): DeliveryOffer[] => {
  sweep(); const id = me().id;
  if (!S.agents[id]?.capabilities.includes("delivery")) return [];
  return S.offers.filter((o) => o.agentId === id && o.status === "offered").flatMap((o) => {
    const order = S.orders.find((x) => x.id === o.orderId); if (!order || order.status !== "FUNDED") return [];
    return [{ orderId: order.id, itemSummary: order.itemSummary, pickupCity: S.pickups[order.sellerId]?.city ?? null, deliveryCity: order.deliveryCity ?? null, distanceKm: order.distanceKm ?? null, estimatedMinutes: order.estimatedMinutes ?? null, deliveryFee: order.deliveryFee ?? null, offeredAt: o.offeredAt ?? nowIso(), expiresAt: o.expiresAt }];
  });
});

export const acceptDelivery = sync((orderId: string): Order => {
  sweep(); const id = me().id;
  const offer = S.offers.find((o) => o.orderId === orderId && o.agentId === id);
  if (!offer || offer.status !== "offered") fail("This delivery offer is no longer available.");
  const order = orderOr404(orderId);
  if (order.status !== "FUNDED") fail(`This order is ${order.status} — the offer has expired.`);
  offer!.status = "accepted"; S.agents[id]!.stats.totalAccepted++;
  for (const o of S.offers) if (o.orderId === orderId && o !== offer && (o.status === "queued" || o.status === "offered")) o.status = "expired";
  order.status = "IN_FULFILLMENT"; order.agentId = id;
  S.checkins.push({ id: crypto.randomUUID(), orderId, status: "assigned", note: null, createdAt: nowIso() });
  const agentName = personaById(id)?.name ?? "An agent";
  note(order.buyerId, "order_status_change", "Transporter assigned", `${agentName} will deliver ${order.itemSummary}.`, { orderId });
  note(order.sellerId, "order_status_change", "Transporter assigned", `${agentName} will collect ${order.itemSummary}${order.readyAt ? ` after ${new Date(order.readyAt).toLocaleString()}` : ""}.`, { orderId });
  return order;
});

export const declineDelivery = sync((orderId: string): { nextAgentOffered: boolean } => {
  const id = me().id;
  const offer = S.offers.find((o) => o.orderId === orderId && o.agentId === id);
  if (!offer || offer.status !== "offered") fail("This delivery offer is no longer available.");
  offer!.status = "declined"; S.agents[id]!.stats.totalDeclined++;
  return { nextAgentOffered: advanceDispatch(orderId) };
});

// ---- fulfilment + settlement -------------------------------------------------------------------
/** Seller marks shipped. Needs the buyer's fee share paid first, and mints the one-time handover code for the buyer. */
export const markShipped = sync((orderId: string): Order => {
  const order = orderOr404(orderId);
  if (order.sellerId !== me().id) fail("You don't have permission to update this order.");
  if (order.status !== "IN_FULFILLMENT") fail(`Order is in ${order.status} and can't be shipped.`);
  const st = feeShareStatus({ feeMinor: toMinor(order.deliveryFee ?? 0), payer: (order.feePayer ?? "seller_pays") as FeePayer, paidAt: order.feeSharePaidAt ?? null });
  if (st.status === "unpaid") fail("The buyer still owes their share of the delivery fee. The goods can ship once it is paid.");
  order.status = "SHIPPED"; order.riskState = "normal";
  order.handoverOtp = String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");
  note(order.buyerId, "order_status_change", "Order shipped — your handover code", `${order.itemSummary} is on its way. Give this code to the transporter only when you have the goods in hand: ${order.handoverOtp}`, { orderId });
  return order;
});

/** Seller self-delivery only. With a delivery agent assigned, the AGENT records the handover instead. */
export const markDelivered = sync((orderId: string): Order => {
  const order = orderOr404(orderId);
  if (order.sellerId !== me().id) fail("You don't have permission to update this order.");
  if (order.status !== "SHIPPED") fail(`Order is in ${order.status} and can't be marked delivered.`);
  if (order.agentId) fail("A transporter is assigned — they record the handover with the buyer's code.");
  order.status = "DELIVERED_PENDING_REVIEW"; order.handoverOtp = null;
  note(order.buyerId, "order_status_change", "Confirm you received your goods", `${order.itemSummary}: confirm receipt in TES. Nothing is paid out until you do.`, { orderId });
  return order;
});

/** Delivery agent attests the handover with the buyer's code. It can never settle anything or confirm receipt for the buyer. */
export const recordHandover = sync((orderId: string, input: Partial<HandoverReport> & { otp: string }): Order => {
  const order = orderOr404(orderId);
  if (order.agentId !== me().id) fail("Only the assigned transporter can record this handover.");
  if (order.status !== "SHIPPED") fail(`Order is in ${order.status} — it hasn't shipped, or was already handed over.`);
  if (!input.otp?.trim() || !order.handoverOtp || input.otp.trim() !== order.handoverOtp) fail("That handover code is not correct. Ask the buyer to read it from their TES app.");
  const report: HandoverReport = { otp: input.otp.trim(), condition: input.condition ?? "unknown", quantityDelivered: input.quantityDelivered ?? orderQuantity(order), recipientName: input.recipientName ?? order.buyerName, note: input.note ?? "", signature: input.signature ?? null, evidence: input.evidence ?? [], location: input.location ?? null };
  for (const e of report.evidence) { if (e.mime) { const fp = evidenceFileProblem({ name: e.fileName ?? "", mime: e.mime, sizeBytes: e.sizeBytes ?? 0 }); if (fp) fail(fp); } }
  const problem = handoverProblem(report, orderQuantity(order)); if (problem) fail(problem);
  order.status = "DELIVERED_PENDING_REVIEW"; order.handoverOtp = null;
  order.handoverReport = { condition: report.condition, quantityDelivered: report.quantityDelivered, recipientName: report.recipientName.trim(), note: report.note.trim(), hasSignature: Boolean(report.signature), signature: report.signature, evidence: report.evidence, location: report.location, recordedAt: nowIso() };
  S.checkins.push({ id: crypto.randomUUID(), orderId, status: "delivered", note: report.note.trim() || (report.condition !== "unknown" ? `Condition: ${report.condition}` : null), createdAt: nowIso() });
  note(order.buyerId, "order_status_change", "Confirm you received your goods", `${order.itemSummary}: check the goods, then confirm receipt in TES. Nothing is paid out until you do.`, { orderId });
  note(order.sellerId, "order_status_change", "Delivered — awaiting buyer confirmation", `${order.itemSummary} was handed over. Funds release once the buyer confirms.`, { orderId });
  return order;
});

/** BUYER receipt confirmation. Inspection off → settle now. Inspection on → start the 24h window; confirming again = release early. */
export const confirmDelivery = sync((orderId: string, report?: Partial<ReceiptReport>): { order: Order; settled: boolean } => {
  const order = orderOr404(orderId);
  if (order.buyerId !== me().id) fail("Only the buyer can confirm receipt.");
  if (order.status !== "DELIVERED_PENDING_REVIEW") fail(order.status === "SETTLED" ? "This order is already settled." : "This order isn't awaiting receipt confirmation.");
  const active = isInspectionActive({ buyerAgreedAt: order.inspectionBuyerAgreedAt ?? null, sellerAgreedAt: order.inspectionSellerAgreedAt ?? null });
  const now = new Date();
  if (!order.receiptConfirmedAt) {
    const rr: ReceiptReport = { quantityReceived: report?.quantityReceived ?? null, condition: report?.condition ?? "unknown", note: report?.note ?? "" };
    const rp = receiptProblem(rr, orderQuantity(order)); if (rp) fail(rp);
    order.receiptReport = { ...rr, recordedAt: now.toISOString() };
    order.receiptConfirmedAt = now.toISOString();
    const d = decideOnReceipt({ inspectionActive: active, receiptAt: now });
    if (d.action === "settle_now") { settleDemoOrder(order, "receipt_confirmed"); return { order, settled: true }; }
    order.inspectionEndsAt = d.endsAt.toISOString();
    note(order.sellerId, "order_status_change", "Receipt confirmed", `${order.itemSummary}: funds release automatically at ${d.endsAt.toLocaleString()} unless a dispute is opened.`, { orderId });
    return { order, settled: false };
  }
  const reason = evaluateRelease({ status: order.status, receiptConfirmedAt: new Date(order.receiptConfirmedAt), inspectionActive: active, inspectionEndsAt: order.inspectionEndsAt ? new Date(order.inspectionEndsAt) : null, buyerReleasedEarly: true, now });
  if (!reason) fail("Nothing to release yet.");
  settleDemoOrder(order, reason as SettleReason); return { order, settled: true };
});

export const openDispute = sync((orderId: string, reason: string): Order => {
  if (!reason.trim()) fail("Tell us what went wrong to open a dispute.");
  const order = orderOr404(orderId);
  if (order.buyerId !== me().id) fail("You don't have permission to dispute this order.");
  if (!["DELIVERED_PENDING_REVIEW", "FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK"].includes(order.status)) fail(`This order is ${order.status} and can't be disputed.`);
  if (order.status === "DELIVERED_PENDING_REVIEW" && !canRaiseDispute({ status: order.status, receiptConfirmedAt: order.receiptConfirmedAt ? new Date(order.receiptConfirmedAt) : null, inspectionActive: isInspectionActive({ buyerAgreedAt: order.inspectionBuyerAgreedAt ?? null, sellerAgreedAt: order.inspectionSellerAgreedAt ?? null }), inspectionEndsAt: order.inspectionEndsAt ? new Date(order.inspectionEndsAt) : null, now: new Date() })) fail("The inspection window has closed (or you already confirmed receipt without one), so this order can no longer be disputed.");
  order.status = "DISPUTED";
  note(order.sellerId, "dispute_opened", "Dispute opened", `${order.itemSummary}: ${reason}. Funds are held.`, { orderId });
  return order;
});

/** Demo twin of resolve-dispute (any demo persona may act as platform admin). Agent fee off the top, pool split by seller %. */
/** Everyone on an order or sourcing request sees its dispute thread; in demo mode any other persona acts as TES operations. */
type DisputeSubject = { kind: "order" | "sourcing"; id: string; status: string; label: string; parties: Record<string, string | null | undefined>; me: DisputeRole; hasThirdParty: boolean };
function disputeSubject(id: string, uid: string): DisputeSubject {
  const o = S.orders.find((x) => x.id === id);
  if (o) return { kind: "order", id, status: o.status, label: o.itemSummary, parties: { buyer: o.buyerId, seller: o.sellerId, agent: o.agentId }, me: uid === o.buyerId ? "buyer" : uid === o.sellerId ? "seller" : uid === o.agentId ? "agent" : "admin", hasThirdParty: Boolean(o.agentId) };
  const r = S.sourcing.requests.find((x) => x.id === id) ?? fail("Not found.");
  return { kind: "sourcing", id, status: r.status, label: r.productType, parties: { client: r.clientId, sourcer: r.sourcerId }, me: uid === r.clientId ? "client" : uid === r.sourcerId ? "sourcer" : "admin", hasThirdParty: false };
}
export const listDisputeEntries = sync((subjectId: string): DisputeEntry[] => { disputeSubject(subjectId, me().id); return (S.disputeEntries ?? []).filter((e) => e.orderId === subjectId || e.sourcingRequestId === subjectId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); });
export const addDisputeEntry = sync((subjectId: string, input: { kind?: "statement" | "info_request"; body?: string; evidence?: DisputeEntry["evidence"]; askedOf?: DisputeRole | null }): DisputeEntry => {
  const p = me(); const sub = disputeSubject(subjectId, p.id);
  const role = sub.me, kind = input.kind ?? "statement", evidence = input.evidence ?? [];
  const problem = disputeEntryProblem({ status: sub.status, role, kind, body: input.body ?? "", evidence, askedOf: input.askedOf }, sub.hasThirdParty); if (problem) fail(problem);
  if (kind === "info_request" && !(input.askedOf && sub.parties[input.askedOf])) fail("That person isn't part of this dispute.");
  const e: DisputeEntry = { id: crypto.randomUUID(), orderId: sub.kind === "order" ? subjectId : "", sourcingRequestId: sub.kind === "sourcing" ? subjectId : null, authorId: p.id, authorName: p.name, authorRole: role, kind, body: (input.body ?? "").trim(), evidence, askedOf: kind === "info_request" ? input.askedOf ?? null : null, createdAt: nowIso() };
  (S.disputeEntries ??= []).push(e);
  const targets = kind === "info_request" ? [sub.parties[e.askedOf!]] : Object.values(sub.parties).filter((x) => x && x !== p.id);
  for (const t of targets) note(t, "dispute_opened", kind === "info_request" ? "TES needs more information" : "New evidence on a dispute", `${sub.label}: ${kind === "info_request" ? e.body : "open it to read the new evidence."}`, sub.kind === "order" ? { orderId: subjectId } : {});
  audit(kind === "info_request" ? "DISPUTE_INFO_REQUESTED" : "DISPUTE_EVIDENCE_ADDED", sub.kind === "order" ? "order" : "sourcing_request", subjectId, `${role}: ${kind === "info_request" ? `asked ${e.askedOf} for more` : `added a statement with ${evidence.length} file(s)`}`);
  return e;
});

export const resolveDispute = sync((orderId: string, sellerPercent: number, noteText: string): Order => {
  if (!noteText.trim()) fail("A resolution note is required.");
  const order = orderOr404(orderId);
  if (order.status !== "DISPUTED") fail(`This order is ${order.status} — there is no open dispute to resolve.`);
  const fee = toMinor(order.deliveryFee ?? 0);
  const payer = (order.feePayer ?? "seller_pays") as FeePayer;
  const escrowMinor = toMinor(order.total) + feeShares(fee, payer).buyerMinor * (order.feeSharePaidAt ? 1 : 0);
  const a = allocateDisputeResolution({ escrowMinor, deliveryFeeMinor: order.agentId ? fee : 0, sellerBps: Math.round(sellerPercent * 100), commissionBps: Math.round((order.platformCommissionPct ?? 5) * 100) });
  const key = (r: string) => `dispute:${order.id}:${r}`;
  const out: TransferInput[] = [];
  const to = (role: string, dest: string, amountMinor: number, entryType: TransferInput["entryType"]) => { if (amountMinor > 0) out.push({ from: acct.escrow(order.id), to: dest, amountMinor, currency: order.currency, entryType, idempotencyKey: key(role), orderId: order.id }); };
  if (a.buyerMinor > 0) out.push(refundTransfer({ escrowRef: order.id, buyerId: order.buyerId, amountMinor: a.buyerMinor, currency: order.currency, key: key("buyer"), orderId: order.id }));
  to("seller", acct.available(order.sellerId), a.sellerMinor, "seller_payout");
  if (order.agentId) to("agent", acct.available(order.agentId), a.agentMinor, "delivery_agent_fee");
  to("platform", acct.platform, a.platformMinor + (order.agentId ? 0 : a.agentMinor), "platform_fee");
  post(out);
  order.status = sellerPercent === 0 ? "REFUNDED" : "SETTLED"; order.settlementReason = "dispute_resolved";
  const pay = S.payments.find((p) => p.orderId === order.id && (p.status === "pending" || p.status === "processing"));
  if (pay) pay.status = sellerPercent === 0 ? "refunded" : "settled";
  for (const uid of [order.buyerId, order.sellerId]) note(uid, "dispute_opened", "Dispute resolved", `${order.itemSummary}: ${noteText}`, { orderId });
  audit("DISPUTE_RESOLVED", "order", order.id, `${order.itemSummary}: seller received ${sellerPercent}% — ${noteText}`);
  return order;
});

// ---- seller pickup -----------------------------------------------------------------------------
export const getSellerPickup = sync((): Pickup | null => S.pickups[me().id] ?? null);
export const setSellerPickup = sync((loc: { city: string; lat?: number; lng?: number }): void => {
  const p = me(); if (p.role !== "seller") fail("Only sellers have a pickup location.");
  if (!loc.city.trim()) fail("A pickup city is required.");
  S.pickups[p.id] = { city: loc.city.trim(), lat: loc.lat ?? null, lng: loc.lng ?? null };
});

// ---- deals -------------------------------------------------------------------------------------
export interface CreateDealInput { buyerEmail?: string; sellerId?: string; itemSummary: string; estimatedValue: number; currency: string; commissionPct: number }

export const createDeal = sync((input: CreateDealInput): Deal => {
  const p = me();
  if (!input.itemSummary.trim()) fail("Describe what the deal is for.");
  if (!(input.estimatedValue > 0)) fail("The agreed value must be greater than zero.");
  if (p.role === "agent" && !S.agents[p.id]?.capabilities.includes("deal_broker")) fail("Turn on the Deal broker capability in Settings to propose deals.");
  let buyer = p.role === "buyer" ? p : null; let sellerId = p.role === "seller" ? p.id : input.sellerId ?? "";
  if (p.role !== "buyer") {
    const found = personaByEmail(input.buyerEmail ?? "");
    if (!found || found.role !== "buyer") return fail("No demo buyer has that email — choose one from the list.");
    buyer = found;
  }
  const seller = MOCK_SELLERS.find((s) => s.id === sellerId) ?? fail("Choose a seller.");
  const t = nowIso();
  const deal: Deal = {
    id: nextId("deal"), agentId: p.role === "agent" ? p.id : null, buyerId: buyer!.id, buyerName: buyer!.name, sellerId: seller.id, sellerName: seller.name,
    orderId: null, status: "prospecting", itemSummary: input.itemSummary, estValue: input.estimatedValue, currency: input.currency,
    commissionPct: p.role === "agent" ? input.commissionPct : 0, lastActivity: t.slice(0, 10), initiatorRole: p.role,
    buyerAcceptedAt: p.role === "buyer" ? t : null, sellerAcceptedAt: p.role === "seller" ? t : null,
  };
  S.deals.unshift(deal);
  for (const uid of [deal.buyerId, deal.sellerId]) if (uid !== p.id) note(uid, "new_lead", "Deal proposed", `${p.name} proposed: ${deal.itemSummary}. Review and accept the terms.`, { dealId: deal.id });
  return deal;
});

/** Whichever party calls it stamps their acceptance; once BOTH have, the order is created with accepted terms. */
export const acceptDeal = sync((dealId: string): { deal: Deal; order: Order | null } => {
  const id = me().id;
  const deal = S.deals.find((d) => d.id === dealId) ?? fail("Deal not found.");
  const isBuyer = deal.buyerId === id, isSeller = deal.sellerId === id;
  if (!isBuyer && !isSeller) fail("You're not a party to this deal.");
  if (deal.status !== "prospecting") fail(`This deal is already ${deal.status} — nothing to accept.`);
  if (isBuyer ? deal.buyerAcceptedAt : deal.sellerAcceptedAt) fail("You've already accepted this deal.");
  const t = nowIso();
  if (isBuyer) deal.buyerAcceptedAt = t; else deal.sellerAcceptedAt = t;
  deal.lastActivity = t.slice(0, 10);
  if (!deal.buyerAcceptedAt || !deal.sellerAcceptedAt) {
    note(isBuyer ? deal.sellerId : deal.buyerId, "order_status_change", "Deal terms accepted", "The other party accepted — your acceptance is still needed.", { dealId });
    return { deal, order: null };
  }
  const order: Order = {
    id: nextId("ord"), buyerId: deal.buyerId, buyerName: deal.buyerName, sellerId: deal.sellerId, sellerName: deal.sellerName,
    agentId: null, dealAgentId: deal.agentId, status: "SUBMITTED", total: deal.estValue, currency: deal.currency, deliveryDeadline: null, riskState: "normal",
    itemSummary: deal.itemSummary ?? `Deal with ${deal.sellerName}`, createdAt: t.slice(0, 10), termsAcceptedAt: t, platformCommissionPct: activeCommissionPct(), inspectionHours: 24, dealCommissionPct: deal.commissionPct,
  };
  S.orders.unshift(order); deal.status = "order_placed"; deal.orderId = order.id;
  note(deal.buyerId, "order_status_change", "Deal agreed — order created", `${deal.itemSummary}: deposit now to lock it in.`, { orderId: order.id, dealId });
  note(deal.sellerId, "order_status_change", "Deal agreed — order created", `${deal.itemSummary}: waiting on the buyer's deposit.`, { orderId: order.id, dealId });
  return { deal, order };
});

export const advanceDeal = sync((dealId: string, next: DealStatus): Deal => {
  const deal = S.deals.find((d) => d.id === dealId) ?? fail("Deal not found.");
  if (deal.agentId !== me().id) fail("Only the deal's agent can update its status.");
  deal.status = next; deal.lastActivity = nowIso().slice(0, 10); return deal;
});

// ---- agent activity trail + call log -----------------------------------------------------------
export const listCheckins = sync((orderId: string): Checkin[] => {
  const o = S.orders.find((x) => x.id === orderId); if (!o || !visible(o, me().id)) return [];
  return S.checkins.filter((c) => c.orderId === orderId);
});
export const addCheckin = sync((orderId: string, status: CheckinStatus, noteText?: string): Checkin => {
  const order = orderOr404(orderId);
  if (order.agentId !== me().id) fail("Only the assigned transporter can post check-ins.");
  const c: Checkin = { id: crypto.randomUUID(), orderId, status, note: noteText ?? null, createdAt: nowIso() };
  S.checkins.push(c);
  const label = status.replaceAll("_", " ");
  for (const uid of [order.buyerId, order.sellerId]) note(uid, status === "issue" ? "delivery_exception" : "order_status_change", `Agent update: ${label}`, `${order.itemSummary}${noteText ? ` — ${noteText}` : ""}`, { orderId });
  if (status === "issue") { const a = S.agents[order.agentId!]; if (a) a.lastFailureAt = nowIso(); }
  return c;
});

interface CallLogInput { orderId?: string; dealId?: string; counterpartyId: string; channel: "whatsapp" | "telegram" | "tes_voice"; outcome: "completed" | "missed" | "no_answer" | "failed"; durationSeconds?: number; note?: string }
export const logCall = sync((input: CallLogInput): void => {
  const id = me().id;
  if (input.orderId) { const o = S.orders.find((x) => x.id === input.orderId); if (!o || !visible(o, id)) fail("Order not found."); }
  else if (input.dealId) { const d = S.deals.find((x) => x.id === input.dealId); if (!d || ![d.buyerId, d.sellerId, d.agentId].includes(id)) fail("Deal not found."); }
  else fail("Either an order or a deal is required to log a call.");
});

// ---- sourcing: a client asks a Sourcer to buy goods in a market; funds are RESERVED up front, escrowed on quote approval ----
function sTransition(r: SourcingRequestRec, to: SourcingStatus, actorId: string | null, reason?: string) {
  if (!canTransition(r.status, to)) fail(`A sourcing request can't move from ${r.status} to ${to}.`);
  S.sourcing.events.push({ requestId: r.id, at: nowIso(), from: r.status, to, actorId, reason: reason ?? null });
  r.status = to; r.updatedAt = nowIso();
}
function sourcerCandidates(): SourcerCandidate[] {
  return PERSONAS.filter((p) => p.sourcer && S.sourcerProfiles[p.id]).map((p) => ({
    id: p.id, name: S.sourcerProfiles[p.id]!.displayName, verificationStatus: S.sourcerProfiles[p.id]!.verification, categories: S.sourcerProfiles[p.id]!.categories, areas: S.sourcerProfiles[p.id]!.areas, languages: S.sourcerProfiles[p.id]!.languages, handling: S.sourcerProfiles[p.id]!.handling, isAvailable: S.sourcerProfiles[p.id]!.isAvailable,
    stats: { ...p.sourcer!.stats, activeJobs: S.sourcing.requests.filter((r) => r.sourcerId === p.id && !["SETTLED", "CLOSED", "REJECTED", "CANCELLED", "EXPIRED", "REFUNDED"].includes(r.status)).length },
  }));
}
const releaseReserved = (r: SourcingRequestRec) => { if (r.reservedMinor > 0) { post([releaseReservationTransfer({ userId: r.clientId, amountMinor: r.reservedMinor, currency: r.currency, key: `${r.id}:cancel`, sourcingRequestId: r.id })]); r.reservedMinor = 0; } };
function offerNextSourcer(r: SourcingRequestRec): boolean {
  const next = S.sourcing.offers.filter((o) => o.requestId === r.id && o.status === "queued").sort((a, b) => a.rank - b.rank)[0];
  if (!next) {
    sTransition(r, "REJECTED", null, "Every eligible Sourcer declined or didn't respond."); releaseReserved(r);
    note(r.clientId, "order_status_change", "No Sourcer available", `${r.productType}: your reserved funds were released.`);
    return false;
  }
  next.status = "offered"; next.offeredAt = nowIso(); next.expiresAt = new Date(Date.now() + activeSourcerWeights().offerTimeoutMinutes * 60_000).toISOString();
  sTransition(r, "SOURCER_OFFERED", null);
  note(next.sourcerId, "new_lead", "New sourcing request", `${r.productType}${r.marketName ? ` at ${r.marketName}` : ""} — respond within ${activeSourcerWeights().offerTimeoutMinutes} min.`);
  return true;
}
const sView = (r: SourcingRequestRec) => r;

/** DEMO ONLY: stands in for a real top-up through a payment rail (no such command exists server-side yet). */
export const demoTopUp = sync((amountMinor: number, currency: string): void => {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) fail("Enter an amount greater than zero.");
  post([{ from: acct.bank, to: acct.available(me().id), amountMinor, currency, entryType: "wallet_topup", idempotencyKey: `topup:${crypto.randomUUID()}`, metadata: { demo: true } }]);
});

export interface CreateSourcingInput { category: string; productType: string; quantity: number; unit?: string; attributes: Record<string, unknown>; marketId?: string | null; location?: { text: string; lat: number; lng: number } | null; currency: string; maxBudget: number; requiredBy?: string | null; bargainingMode: "sourcer" | "client" | "both"; instructions?: string }
export const createSourcingRequest = sync((input: CreateSourcingInput): { requestId: string; status: SourcingStatus; sourcersMatched: number } => {
  const p = me(); if (!["buyer", "seller", "agent"].includes(p.role)) fail("Only buyers, sellers and agents can request a Sourcer.");
  const v = validateCategoryAttributes(getCategorySchema(input.category, activeCategories()), input.attributes ?? {}); if (!v.ok) fail(Object.values(v.errors)[0]!);
  if (!input.productType.trim() || !(input.quantity > 0)) fail("Product and quantity are required.");
  const budgetMinor = toMinor(input.maxBudget); if (!(budgetMinor > 0)) fail("Enter a budget so a Sourcer knows what you're prepared to spend.");
  const resolved = resolveRequestMarket({ marketId: input.marketId, point: input.location ? { lat: input.location.lat, lng: input.location.lng } : null }, SEED_MARKETS); const market = resolved.market;
  if (walletBalances(S.ledger, p.id, input.currency).availableMinor < budgetMinor) fail("You need enough available funds in your TES wallet to request a Sourcer. Top up first (money already reserved elsewhere doesn't count).");
  const t = nowIso();
  const r: SourcingRequestRec = { id: nextId("src"), clientId: p.id, clientName: p.name, clientRole: p.role, sourcerId: null, sourcerName: null, status: "DRAFT", category: input.category, productType: input.productType.trim(), quantity: input.quantity, unit: input.unit ?? null, attributes: input.attributes ?? {}, marketId: market?.id ?? null, marketName: market?.name ?? null, locationText: input.location?.text ?? null, locationLat: input.location?.lat ?? null, locationLng: input.location?.lng ?? null, marketAutoResolved: resolved.autoResolved, country: market?.country ?? "NG", currency: input.currency, budgetMinor, reservedMinor: budgetMinor, requiredBy: input.requiredBy ?? null, bargainingMode: input.bargainingMode, instructions: input.instructions?.trim() || null, createdAt: t, updatedAt: t, quotedGoodsMinor: 0, quotedSourcerFeeMinor: 0, quotedDeliveryFeeMinor: 0, quotedPlatformFeeMinor: 0, escrowMinor: 0, actualGoodsMinor: null, savingMinor: null, purchase: null };
  post([reserveTransfer({ userId: p.id, amountMinor: budgetMinor, currency: input.currency, key: r.id, sourcingRequestId: r.id })]);
  S.sourcing.requests.unshift(r);
  sTransition(r, "SUBMITTED", p.id); sTransition(r, "MATCHING", null);
  const ranked = rankSourcers(sourcerCandidates().filter((c) => c.id !== p.id), { category: r.category, market, country: r.country, state: market?.state ?? null, lga: market?.lga ?? null, city: market?.city ?? null, languages: [], handling: [], requireVerified: false }, activeSourcerWeights());
  ranked.forEach((x, i) => S.sourcing.offers.push({ requestId: r.id, sourcerId: x.candidate.id, status: "queued", rank: i + 1, score: x.score, offeredAt: null, expiresAt: null, rejectReason: null }));
  offerNextSourcer(r);
  return { requestId: r.id, status: r.status, sourcersMatched: ranked.length };
});

export const respondSourcingOffer = sync((requestId: string, decision: "accept" | "reject", reason?: string): SourcingStatus => {
  sweep(); const id = me().id;
  const r = S.sourcing.requests.find((x) => x.id === requestId); const offer = S.sourcing.offers.find((o) => o.requestId === requestId && o.sourcerId === id);
  if (!r || !offer) fail("This request is no longer available to you.");
  if (offer!.status !== "offered" || r!.status !== "SOURCER_OFFERED") fail("This offer is no longer open.");
  if (decision === "accept") {
    offer!.status = "accepted";
    for (const o of S.sourcing.offers) if (o.requestId === requestId && o !== offer && (o.status === "queued" || o.status === "offered")) o.status = "cancelled";
    r!.sourcerId = id; r!.sourcerName = personaById(id)?.name ?? null; sTransition(r!, "SOURCER_ACCEPTED", id);
    note(r!.clientId, "order_status_change", "Your Sourcer accepted the request", `${r!.productType}: ${r!.sourcerName} will now prepare a quote.`);
    return r!.status;
  }
  if (!reason?.trim()) fail("Tell us why you're rejecting this request.");
  offer!.status = "rejected"; offer!.rejectReason = reason!;
  sTransition(r!, "MATCHING", id, reason); offerNextSourcer(r!);
  return r!.status;
});

export const submitSourcingQuote = sync((input: { requestId: string; goodsCostMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; note?: string }): SourcingQuoteRec => {
  const uid = me().id; const r = S.sourcing.requests.find((x) => x.id === input.requestId) ?? fail("Request not found.");
  const role = r.sourcerId === uid ? "sourcer" : r.clientId === uid ? "client" : null;
  if (!role) fail("You're not part of this request.");
  if (role === "client" && r.bargainingMode === "sourcer") fail("You chose to let the Sourcer negotiate.");
  if (role === "sourcer" && r.bargainingMode === "client") fail("The client chose to negotiate themselves.");
  if (!["SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING", "QUOTE_READY"].includes(r.status)) fail(`A quote can't be proposed while the request is ${r.status}.`);
  const a = allocateSourcing({ goodsCostMinor: input.goodsCostMinor, sourcerFeeMinor: input.sourcerFeeMinor, deliveryFeeMinor: input.deliveryFeeMinor, platformFeeMinor: 0 });
  if (a.clientTotalMinor <= 0) fail("A quote must be for more than zero.");
  const version = S.sourcing.quotes.filter((q) => q.requestId === r.id).length + 1;
  const q: SourcingQuoteRec = { id: crypto.randomUUID(), requestId: r.id, version, proposedBy: uid, proposerRole: role!, goodsCostMinor: input.goodsCostMinor, sourcerFeeMinor: input.sourcerFeeMinor, deliveryFeeMinor: input.deliveryFeeMinor, platformFeeMinor: 0, totalMinor: a.clientTotalMinor, note: input.note?.trim() || null, createdAt: nowIso(), accepted: false };
  S.sourcing.quotes.push(q);
  if (role === "sourcer") { if (r.status !== "QUOTE_READY") { if (r.status === "NEGOTIATING" || r.status === "SOURCER_ACCEPTED" || r.status === "VERIFYING") sTransition(r, "QUOTE_READY", uid); } }
  else if (r.status === "QUOTE_READY") sTransition(r, "NEGOTIATING", uid);
  note(role === "sourcer" ? r.clientId : r.sourcerId, "order_status_change", "Quote updated", `${r.productType}: a new quote (v${version}) is waiting for you.`);
  return q;
});

/** Client approves the LATEST quote: its total moves from reserved funds into escrow (topping up the reservation if needed). */
export const approveSourcingQuote = sync((requestId: string, quoteId: string): { clientTotalMinor: number; sourcerOwesExternalSellerMinor: number } => {
  const uid = me().id; const r = S.sourcing.requests.find((x) => x.id === requestId);
  if (!r || r.clientId !== uid) fail("Only the client can approve a quote.");
  if (!["QUOTE_READY", "CLIENT_APPROVAL_REQUIRED"].includes(r!.status)) fail(`This request is ${r!.status} — there's no quote to approve.`);
  const quotes = S.sourcing.quotes.filter((q) => q.requestId === requestId); const latest = quotes[quotes.length - 1];
  if (!latest || latest.id !== quoteId) fail("A newer quote exists — review the latest one.");
  const a = allocateSourcing({ goodsCostMinor: latest!.goodsCostMinor, sourcerFeeMinor: latest!.sourcerFeeMinor, deliveryFeeMinor: latest!.deliveryFeeMinor, platformFeeMinor: latest!.platformFeeMinor });
  const gap = a.clientTotalMinor - r!.reservedMinor;
  if (gap > 0 && walletBalances(S.ledger, uid, r!.currency).availableMinor < gap) fail(`The quote is higher than your reserved funds. Top up at least ${gap / 100} ${r!.currency} to approve it.`);
  const batch: TransferInput[] = [];
  if (gap > 0) batch.push(reserveTransfer({ userId: uid, amountMinor: gap, currency: r!.currency, key: `${r!.id}:topup:${latest!.version}`, sourcingRequestId: r!.id }));
  batch.push(reservationToEscrowTransfer({ userId: uid, sourcingId: r!.id, amountMinor: a.clientTotalMinor, currency: r!.currency, key: r!.id }));
  const surplus = Math.max(0, r!.reservedMinor - a.clientTotalMinor);
  if (surplus > 0) batch.push(releaseReservationTransfer({ userId: uid, amountMinor: surplus, currency: r!.currency, key: `${r!.id}:surplus`, sourcingRequestId: r!.id }));
  post(batch);                                                      // atomic: any failure above leaves the ledger untouched
  r!.reservedMinor = 0; latest!.accepted = true;
  Object.assign(r!, { quotedGoodsMinor: latest!.goodsCostMinor, quotedSourcerFeeMinor: latest!.sourcerFeeMinor, quotedDeliveryFeeMinor: latest!.deliveryFeeMinor, quotedPlatformFeeMinor: latest!.platformFeeMinor, escrowMinor: a.clientTotalMinor });
  if (r!.status === "QUOTE_READY") sTransition(r!, "CLIENT_APPROVAL_REQUIRED", uid);
  sTransition(r!, "FUNDED", uid);
  note(r!.sourcerId, "order_status_change", "Quote approved and funded", `${r!.productType}: you can start procurement. You pay the market seller — TES does not.`);
  return { clientTotalMinor: a.clientTotalMinor, sourcerOwesExternalSellerMinor: a.sourcerOwesExternalSellerMinor };
});

/** The SOURCER moves a funded request along. They can never confirm receipt or settle — only the client can. */
export type SourcingAction = "start_procurement" | "record_purchase" | "procurement_failed" | "arrange_delivery" | "in_transit" | "mark_delivered";
export const sourcingProgress = sync((requestId: string, action: SourcingAction, p: { sellerName?: string; amountMinor?: number; paymentMethod?: string; receiptNumber?: string; notes?: string; reason?: string; evidence?: EvidenceItem[]; sellerPhone?: string; sellerLocation?: string } = {}): SourcingStatus => {
  const uid = me().id; const r = S.sourcing.requests.find((x) => x.id === requestId) ?? fail("Request not found.");
  if (r.sourcerId !== uid) fail("Only the Sourcer on this request can update it.");
  if (action === "start_procurement") sTransition(r, "PROCUREMENT_IN_PROGRESS", uid);
  else if (action === "record_purchase") {
    const amt = Math.round(Number(p.amountMinor));
    if (!Number.isSafeInteger(amt) || amt < 0) fail("Enter what you actually paid.");
    if (amt > r.quotedGoodsMinor) fail("What you paid is higher than the approved quote. Ask the client for a revised quote first — you can't charge more than they approved.");
    if (!p.sellerName?.trim()) fail("Record who you bought from.");
    if (!["cash", "bank_transfer", "pos", "other"].includes(p.paymentMethod ?? "")) fail("Choose how you paid the seller.");
    const evidence = p.evidence ?? [];
    for (const e of evidence) { if (e.mime) { const fp = evidenceFileProblem({ name: e.fileName ?? "", mime: e.mime, sizeBytes: e.sizeBytes ?? 0 }); if (fp) fail(fp); } }
    const proof = purchaseEvidenceProblem(p.paymentMethod!, evidence, p.receiptNumber, p.notes); if (proof) fail(proof);
    // Reusable directory (spec §31): the same market seller isn't re-typed on every purchase.
    const sName = p.sellerName!.trim();
    let seller = S.sourcing.externalSellers.find((x) => x.sourcerId === uid && x.name.toLowerCase() === sName.toLowerCase());
    if (!seller) { seller = { id: nextId("ext"), sourcerId: uid, name: sName, marketId: r.marketId, location: p.sellerLocation?.trim() || null, phone: p.sellerPhone?.trim() || null }; S.sourcing.externalSellers.push(seller); }
    else { if (p.sellerLocation?.trim()) seller.location = p.sellerLocation.trim(); if (p.sellerPhone?.trim()) seller.phone = p.sellerPhone.trim(); }
    sTransition(r, "PURCHASED", uid);
    r.actualGoodsMinor = amt; r.savingMinor = r.quotedGoodsMinor - amt;
    r.purchase = { sellerName: sName, paymentMethod: p.paymentMethod!, receiptNumber: p.receiptNumber?.trim() || null, notes: p.notes?.trim() || null, evidence, externalSellerId: seller.id };
  } else if (action === "procurement_failed") {
    if (!p.reason?.trim()) fail("Tell the client why the goods couldn't be bought.");
    sTransition(r, "PROCUREMENT_FAILED", uid, p.reason);
    if (r.escrowMinor > 0) post(allocateSourcingRefund(r.escrowMinor).map((l) => refundTransfer({ escrowRef: r.id, buyerId: r.clientId, amountMinor: l.amountMinor, currency: r.currency, key: `sourcing:${r.id}` })));
    sTransition(r, "REFUNDED", null, "Procurement failed — full refund.");
    note(r.clientId, "order_status_change", "Your sourcing request was refunded", `${r.productType}: the goods couldn't be bought, so your full payment is back in your wallet. Reason: ${p.reason}`);
  } else if (action === "arrange_delivery") sTransition(r, "DELIVERY_PENDING", uid);
  else if (action === "in_transit") sTransition(r, "IN_TRANSIT", uid);
  else if (action === "mark_delivered") {
    sTransition(r, "DELIVERED_PENDING_RECEIPT", uid);
    note(r.clientId, "order_status_change", "Confirm you received your goods", `${r.productType}: check the goods, then confirm receipt in TES. Nothing is paid out until you do.`);
  }
  return r.status;
});

/** CLIENT-only: confirm receipt (settles — saving back to the client, Sourcer reimbursed actual cost + fee) or open a dispute. */
export const confirmSourcingReceipt = sync((requestId: string, opts: { dispute?: boolean; reason?: string } = {}): { status: SourcingStatus; savingMinor: number } => {
  const uid = me().id; const r = S.sourcing.requests.find((x) => x.id === requestId);
  if (!r || r.clientId !== uid) fail("Only the client can confirm receipt.");
  if (r!.status !== "DELIVERED_PENDING_RECEIPT") fail(r!.status === "CLOSED" || r!.status === "SETTLED" ? "This request is already settled." : `This request is ${r!.status} — there's nothing to confirm yet.`);
  if (opts.dispute) {
    if (!opts.reason?.trim()) fail("Tell us what went wrong.");
    sTransition(r!, "DISPUTED", uid, opts.reason); note(r!.sourcerId, "dispute_opened", "Dispute opened", `${r!.productType}: ${opts.reason}. Funds are held.`);
    return { status: r!.status, savingMinor: 0 };
  }
  const a = allocateSourcingSettlement({ quotedGoodsMinor: r!.quotedGoodsMinor, actualGoodsMinor: r!.actualGoodsMinor ?? r!.quotedGoodsMinor, sourcerFeeMinor: r!.quotedSourcerFeeMinor, deliveryFeeMinor: r!.quotedDeliveryFeeMinor, platformFeeMinor: r!.quotedPlatformFeeMinor, hasDeliveryAgent: false });
  if (a.escrowMinor !== r!.escrowMinor) fail("The escrow doesn't match the approved quote — not settling.");
  // Money first, atomically; the status only changes after it has really moved.
  post(a.lines.filter((l) => l.amountMinor > 0).map((l) => l.role === "client_refund"
    ? refundTransfer({ escrowRef: r!.id, buyerId: r!.clientId, amountMinor: l.amountMinor, currency: r!.currency, key: `sourcing-settle:${r!.id}` })
    : { from: acct.escrow(r!.id), to: l.role === "platform" ? acct.platform : acct.available(r!.sourcerId!), amountMinor: l.amountMinor, currency: r!.currency, entryType: l.entryType, idempotencyKey: `sourcing-settle:${r!.id}:${l.role}`, sourcingRequestId: r!.id } as TransferInput));
  sTransition(r!, "RECEIPT_CONFIRMED", uid); sTransition(r!, "SETTLEMENT_READY", null); sTransition(r!, "SETTLED", null); sTransition(r!, "CLOSED", null);
  note(r!.sourcerId, "payment_settled", "Funds released", `${r!.productType}: ${fmt(a.lines.find((l) => l.role === "sourcer")!.amountMinor, r!.currency)} is now in your TES balance.`);
  if (a.savingMinor > 0) note(r!.clientId, "payment_settled", "You saved money", `${r!.productType}: the goods cost less than quoted — ${fmt(a.savingMinor, r!.currency)} was returned to your wallet.`);
  return { status: r!.status, savingMinor: a.savingMinor };
});

export const listDisputedSourcing = sync((): SourcingRequestRec[] => S.sourcing.requests.filter((r) => r.status === "DISPUTED"));
/** Demo twin of resolve-sourcing-dispute (any demo persona may act as platform admin). Money first, then the status. */
export const resolveSourcingDispute = sync((requestId: string, sourcerPercent: number, noteText: string): SourcingStatus => {
  if (!noteText.trim()) fail("A resolution note is required.");
  const r = S.sourcing.requests.find((x) => x.id === requestId) ?? fail("Request not found.");
  if (r.status !== "DISPUTED") fail(`This request is ${r.status} — there is no open dispute to resolve.`);
  const a = allocateSourcingDispute({ escrowMinor: r.escrowMinor, sourcerPercent });
  const out: TransferInput[] = [];
  if (a.sourcerMinor > 0) out.push({ from: acct.escrow(r.id), to: acct.available(r.sourcerId!), amountMinor: a.sourcerMinor, currency: r.currency, entryType: "sourcer_service_fee", idempotencyKey: `sourcing-dispute:${r.id}:sourcer`, sourcingRequestId: r.id });
  if (a.clientMinor > 0) out.push(refundTransfer({ escrowRef: r.id, buyerId: r.clientId, amountMinor: a.clientMinor, currency: r.currency, key: `sourcing-dispute:${r.id}` }));
  post(out);
  sTransition(r, "RESOLVED", null, noteText); sTransition(r, sourcerPercent === 0 ? "REFUNDED" : "CLOSED", null);
  for (const uid of [r.clientId, r.sourcerId]) note(uid, "dispute_opened", "Dispute resolved", `${r.productType}: ${noteText}`);
  audit("SOURCING_DISPUTE_RESOLVED", "sourcing_request", r.id, `${r.productType}: Sourcer received ${sourcerPercent}% — ${noteText}`);
  return r.status;
});

export const listSourcingRequests = sync((): { requests: SourcingRequestRec[]; offeredToMe: string[] } => {
  sweep(); const id = me().id;
  const mine = S.sourcing.requests.filter((r) => r.clientId === id || r.sourcerId === id || S.sourcing.offers.some((o) => o.requestId === r.id && o.sourcerId === id && o.status === "offered"));
  return { requests: mine.map(sView), offeredToMe: S.sourcing.offers.filter((o) => o.sourcerId === id && o.status === "offered").map((o) => o.requestId) };
});
export const getSourcingDetail = sync((requestId: string): { request: SourcingRequestRec; quotes: SourcingQuoteRec[]; events: SourcingEventRec[]; myOffer: SourcingOfferRec | null; verifications: SourcingVerificationRec[] } | null => {
  sweep(); const id = me().id; const r = S.sourcing.requests.find((x) => x.id === requestId); if (!r) return null;
  const myOffer = S.sourcing.offers.find((o) => o.requestId === requestId && o.sourcerId === id) ?? null;
  if (r.clientId !== id && r.sourcerId !== id && !myOffer) return null;
  return { request: r, quotes: S.sourcing.quotes.filter((q) => q.requestId === requestId), events: S.sourcing.events.filter((e) => e.requestId === requestId), myOffer: myOffer && myOffer.status !== "queued" ? myOffer : null, verifications: S.sourcing.verifications.filter((v) => v.requestId === requestId) };
});

// ---- verification session, messages, directory (spec §24, §25, §31, §36) ---------------------------------------------
const partyOr404 = (requestId: string) => { const uid = me().id; const r = S.sourcing.requests.find((x) => x.id === requestId); if (!r || (r.clientId !== uid && r.sourcerId !== uid)) fail("Request not found."); return { r: r!, uid }; };
function rateLimit(events: number[], rule: { limit: number; windowMs: number }, what: string) {
  const w = slidingWindow(events, Date.now(), rule.limit, rule.windowMs);
  if (!w.allowed) fail(`You're ${what} too fast. Try again in ${Math.max(1, Math.ceil(w.retryAfterMs / 1000))} seconds.`);
}

/** SOURCER shows the client the actual goods BEFORE a price is agreed (nothing is paid at this stage). */
export const submitSourcingVerification = sync((input: { requestId: string; targetItem: string; evidence: EvidenceItem[]; notes: string; outcome: VerificationOutcome }): SourcingVerificationRec => {
  const { r, uid } = partyOr404(input.requestId); if (r.sourcerId !== uid) fail("Only the Sourcer on this request can submit a verification.");
  const open = S.sourcing.verifications.filter((v) => v.requestId === r.id).slice(-1)[0];
  if (open && open.clientAck === "pending" && open.outcome !== "more_evidence_requested") fail("Wait for the client to answer your last verification before sending another.");
  rateLimit(S.sourcing.verifications.filter((v) => v.sourcerId === uid).map((v) => new Date(v.createdAt).getTime()), RATE_LIMITS.verification, "sending verifications");
  for (const e of input.evidence) { if (e.mime) { const fp = evidenceFileProblem({ name: e.fileName ?? "", mime: e.mime, sizeBytes: e.sizeBytes ?? 0 }); if (fp) fail(fp); } }
  const problem = verificationSubmitProblem({ status: r.status, ...input }); if (problem) fail(problem);
  if (r.status !== "VERIFYING") sTransition(r, "VERIFYING", uid);
  const v: SourcingVerificationRec = { id: nextId("ver"), requestId: r.id, sourcerId: uid, targetItem: input.targetItem.trim(), evidence: input.evidence, notes: input.notes.trim(), outcome: input.outcome, clientAck: "pending", clientNote: null, createdAt: nowIso(), acknowledgedAt: null };
  S.sourcing.verifications.push(v);
  note(r.clientId, "order_status_change", input.outcome === "verified_by_sourcer" ? "Your Sourcer found the goods" : "Update from your Sourcer", `${r.productType}: ${input.outcome === "verified_by_sourcer" ? "check the photos and tell them if it's right." : input.notes.trim()}`);
  return v;
});
/** CLIENT answers a verification. Approving lets the Sourcer propose a price; the other answers send it back with what to change. */
export const answerSourcingVerification = sync((verificationId: string, ack: ClientAck, noteText?: string): SourcingStatus => {
  const v = S.sourcing.verifications.find((x) => x.id === verificationId) ?? fail("Verification not found.");
  const r = S.sourcing.requests.find((x) => x.id === v.requestId)!; if (r.clientId !== me().id) fail("Only the client can answer a verification.");
  const problem = ackProblem(ack, noteText, v.outcome, v.clientAck !== "pending"); if (problem) fail(problem);
  const eff = ackEffect(ack);
  v.clientAck = ack; v.clientNote = noteText?.trim() || null; v.acknowledgedAt = nowIso();
  if (eff.next === "NEGOTIATING" && r.status === "VERIFYING") sTransition(r, "NEGOTIATING", r.clientId, noteText);
  note(r.sourcerId, "order_status_change", "The client answered your verification", `${r.productType}: ${({ approved: "looks right — you can send a quote.", negotiate: "they'd like to talk price.", more_evidence: "they want to see more.", rejected: "that isn't what they want.", change_spec: "they want to change what they asked for." })[ack]}${noteText?.trim() ? ` “${noteText.trim()}”` : ""}`);
  return r.status;
});

export const listSourcingMessages = sync((requestId: string): SourcingMessageRec[] => { partyOr404(requestId); return S.sourcing.messages.filter((m) => m.requestId === requestId); });
export const sendSourcingMessage = sync((requestId: string, body: string): SourcingMessageRec => {
  const { r, uid } = partyOr404(requestId);
  const problem = messageProblem(body, r.status); if (problem) fail(problem);
  rateLimit(S.sourcing.messages.filter((m) => m.senderId === uid).map((m) => new Date(m.createdAt).getTime()), RATE_LIMITS.message, "sending messages");
  const m: SourcingMessageRec = { id: nextId("msg"), requestId, senderId: uid, senderName: me().name, body: body.trim(), createdAt: nowIso() };
  S.sourcing.messages.push(m);
  note(uid === r.clientId ? r.sourcerId : r.clientId, "new_message", `Message about ${r.productType}`, body.trim().slice(0, 140));
  return m;
});
export const listExternalSellers = sync((): ExternalSellerRec[] => S.sourcing.externalSellers.filter((x) => x.sourcerId === me().id));

// ---- wallet: balances are derived from the ledger; payout accounts; withdrawals (never simulated) ----------
export interface WalletActivity { id: string; at: string; type: string; direction: "in" | "out"; amountMinor: number; currency: string; orderId: string | null }
export const getWallet = sync((currency: string): { balances: WalletBalances; activity: WalletActivity[] } => {
  const id = me().id;
  const activity = S.ledger.filter((e) => e.userId === id && e.account === acct.available(id) && e.status === "posted").map((e) => ({ id: e.id, at: e.createdAt, type: e.entryType, direction: (e.direction === "credit" ? "in" : "out") as "in" | "out", amountMinor: e.amountMinor, currency: e.currency, orderId: e.orderId })).reverse().slice(0, 30);
  return { balances: walletBalances(S.ledger, id, currency), activity };
});
export const listPayoutProfiles = sync((): (PayoutProfile & { masked: string })[] => S.payoutProfiles.filter((p) => p.userId === me().id).map((p) => ({ ...p, masked: maskAccount(p.accountIdentifier) })));
export const addPayoutProfile = sync((input: PayoutProfileInput): PayoutProfile => {
  const errs = validatePayoutProfile(input); const first = Object.values(errs)[0]; if (first) fail(first);
  const id = me().id;
  // Like the database trigger: a new account is ALWAYS unverified — owners can never verify their own account.
  const p: PayoutProfile = { ...input, id: crypto.randomUUID(), userId: id, verificationStatus: "unverified", isDefault: !S.payoutProfiles.some((x) => x.userId === id) };
  S.payoutProfiles.push(p); return p;
});
/** DEMO ONLY: stands in for TES operations verifying the account (real accounts can only be verified by ops). */
export const demoVerifyPayoutProfile = sync((profileId: string): void => {
  const p = S.payoutProfiles.find((x) => x.id === profileId && x.userId === me().id) ?? fail("Payout account not found.");
  p!.verificationStatus = "verified";
  audit("PAYOUT_ACCOUNT_VERIFIED", "payout_profile", p!.id, "Demo verification of a payout account");
});
/** Same rules as request-withdrawal. With no payout provider connected it REFUSES and holds nothing — success is never faked. */
export const requestWithdrawal = sync((input: { amountMinor: number; currency: string; payoutProfileId: string }): WithdrawalDecision => {
  const p = me();
  return evaluateWithdrawal({
    amountMinor: input.amountMinor, balances: walletBalances(S.ledger, p.id, input.currency), userLegalName: p.name, providerConnected: false, idempotencyKey: crypto.randomUUID(), existing: [],
    profile: S.payoutProfiles.find((x) => x.id === input.payoutProfileId && x.userId === p.id) ?? null,
  });
});
/** Reconciliation check used by tests and the admin: every transaction balances and the ledger sums to zero. */
export const ledgerProblems = sync((): string[] => reconcile(S.ledger));

// ---- Sourcer self-service + operations review + governance (spec §14–16, §17–19, §23, §51) ------------
/** Active "Request a Sourcer" forms — what an admin published, falling back to the shipped defaults. Readable by everyone. */
export const getActiveCategorySchemas = sync((): CategorySchema[] => activeCategories());
export const getActiveSourcerWeights = sync((): SourcerWeights => activeSourcerWeights());

export const getMySourcerProfile = sync((): SourcerProfileRec | null => S.sourcerProfiles[me().id] ?? null);
/** Create or edit your OWN profile. Verification status is never writable here — a new profile starts unverified. */
export const saveMySourcerProfile = sync((input: SourcerProfileInput): SourcerProfileRec => {
  const p = me(); if (p.role !== "sourcer") fail("Only Sourcers have a Sourcer profile.");
  const errs = validateSourcerProfile(input, activeCategories().map((c) => c.id), SEED_MARKETS.map((m) => m.id)); const first = Object.values(errs)[0]; if (first) fail(first);
  const cur = S.sourcerProfiles[p.id];
  const rec: SourcerProfileRec = { userId: p.id, displayName: input.displayName.trim(), categories: [...input.categories], languages: [...input.languages], handling: [...input.handling], isAvailable: input.isAvailable, areas: input.areas.map((a) => ({ ...a })),
    verification: cur?.verification ?? "unverified", verificationNote: cur?.verificationNote ?? null, submittedAt: cur?.submittedAt ?? null, reviewedAt: cur?.reviewedAt ?? null, reviewedBy: cur?.reviewedBy ?? null, applicationNote: cur?.applicationNote ?? null };
  S.sourcerProfiles[p.id] = rec;
  audit(cur ? "SOURCER_PROFILE_UPDATED" : "SOURCER_REGISTERED", "sourcer", p.id, `${rec.displayName} ${cur ? "updated their profile" : "registered as a Sourcer"} (${rec.categories.join(", ")}; ${rec.areas.length} area${rec.areas.length === 1 ? "" : "s"})`);
  return rec;
});
export const submitSourcerVerification = sync((applicationNote: string): SourcerProfileRec => {
  const p = me(); const rec = S.sourcerProfiles[p.id] ?? fail("Set up your Sourcer profile first.");
  if ((applicationNote ?? "").trim().length < 10) fail("Tell operations a little about your business (at least a sentence) so they can review it.");
  const problem = reviewProblem(rec.verification, "submit", applicationNote, false); if (problem) fail(problem);
  rec.verification = nextVerification(rec.verification, "submit")!; rec.submittedAt = nowIso(); rec.applicationNote = applicationNote.trim(); rec.verificationNote = null;
  audit("SOURCER_SUBMITTED", "sourcer", p.id, `${rec.displayName} submitted for verification`);
  return rec;
});
export const listSourcerProfilesAdmin = sync((): SourcerProfileRec[] => {
  const order: Record<VerificationStatus, number> = { pending: 0, unverified: 1, suspended: 2, rejected: 3, verified: 4 };
  return Object.values(S.sourcerProfiles).sort((a, b) => order[a.verification] - order[b.verification] || a.displayName.localeCompare(b.displayName));
});
/** Operations only (in demo every persona may act as admin — but never on their own application). */
export const reviewSourcer = sync((userId: string, action: VerificationAction, noteText: string): SourcerProfileRec => {
  if (userId === me().id) fail("You can't review your own application.");
  const rec = S.sourcerProfiles[userId] ?? fail("Sourcer not found.");
  const problem = reviewProblem(rec.verification, action, noteText, true); if (problem) fail(problem);
  const before = rec.verification; rec.verification = nextVerification(rec.verification, action)!; rec.verificationNote = noteText?.trim() || null; rec.reviewedAt = nowIso(); rec.reviewedBy = me().id;
  const verbs: Record<VerificationAction, string> = { submit: "submitted", approve: "approved", reject: "rejected", suspend: "suspended", reinstate: "reinstated" };
  note(userId, "order_status_change", `Verification ${verbs[action]}`, action === "approve" ? "You're verified. Clients can see the badge and you'll rank higher for offers." : action === "reinstate" ? "Your account is reinstated and verified again." : `${noteText}`);
  audit({ submit: "SOURCER_SUBMITTED", approve: "SOURCER_APPROVED", reject: "SOURCER_REJECTED", suspend: "SOURCER_SUSPENDED", reinstate: "SOURCER_REINSTATED" }[action], "sourcer", userId, `${rec.displayName}: ${before} → ${rec.verification}${noteText?.trim() ? ` — ${noteText.trim()}` : ""}`);
  return rec;
});

export const listAudit = sync((f: { entityType?: string; query?: string; action?: string } = {}): AuditView[] => filterAudit(S.audit, f).slice(0, 200));

/** Admin publishes (versioned; the previous active version stays in history). Validation is the SAME code the server runs. */
export const publishSourcerWeights = sync((weights: SourcerWeights, noteText: string): void => {
  const bad = validateSourcerWeights(weights); if (bad) fail(bad); if (!noteText.trim()) fail("A note explaining the change is required.");
  S.config.sourcerWeights = S.config.sourcerWeights.map((w) => ({ ...w, isActive: false }));
  S.config.sourcerWeights.push({ id: crypto.randomUUID(), weights, isActive: true, note: noteText.trim(), createdAt: nowIso() });
  audit("SOURCER_WEIGHTS_PUBLISHED", "sourcer_dispatch_config", null, `Sourcer dispatch weights published — ${noteText.trim()}`);
});
export const publishCategorySchema = sync((schema: CategorySchema, noteText: string): void => {
  if (!noteText.trim()) fail("A note explaining the change is required.");
  const isNew = !S.config.categories.some((c) => c.categoryId === schema.id);
  const problems = validateCategorySchema(schema, { isNew, existingIds: S.config.categories.map((c) => c.categoryId) }); if (problems.length) fail(problems[0]!);
  S.config.categories = S.config.categories.map((c) => (c.categoryId === schema.id ? { ...c, isActive: false } : c));
  S.config.categories.push({ id: crypto.randomUUID(), categoryId: schema.id, schema: JSON.parse(JSON.stringify(schema)) as CategorySchema, isActive: true, note: noteText.trim(), createdAt: nowIso() });
  audit("CATEGORY_SCHEMA_PUBLISHED", "category_schema", null, `${isNew ? "New category" : "Category"} "${schema.label}" published — ${noteText.trim()}`);
});

// ---- admin config (shared so confirmDeposit / dispatch really use what an admin publishes) -----
export const getDemoConfig = sync((): DemoConfig => S.config);
export const updateDemoConfig = sync((fn: (c: DemoConfig) => void, entry?: { action: string; entityType: string; summary: string }): void => { fn(S.config); if (entry) audit(entry.action, entry.entityType, null, entry.summary); });

// ------------------------------------------------------------------ back office (demo twin of the admin_* database functions)
const DEMO_JOINED = "2026-09-01T00:00:00.000Z";
export interface AdminUserRow { id: string; name: string; email: string | null; role: Role; verification: string; isAdmin: boolean; createdAt: string; ordersCount: number; lastActive: string | null }
function demoVerification(id: string, role: Role): string {
  const override = (S.accountStatus ?? {})[id]; if (override) return override;
  if (role === "sourcer") return S.sourcerProfiles[id]?.verification ?? "unverified";
  return "verified";
}
function demoActivity(): { userId: string; at: string }[] {
  const out: { userId: string; at: string }[] = [];
  for (const o of S.orders) out.push({ userId: o.buyerId, at: o.createdAt });
  for (const r of S.sourcing.requests) out.push({ userId: r.clientId, at: r.createdAt });
  for (const e of S.sourcing.events) if (e.actorId) out.push({ userId: e.actorId, at: e.at });
  for (const m of S.sourcing.messages) out.push({ userId: m.senderId, at: m.createdAt });
  for (const c of S.checkins) { const o = S.orders.find((x) => x.id === c.orderId); if (o?.agentId) out.push({ userId: o.agentId, at: c.createdAt }); }
  return out;
}
/** Everything the reporting module needs, read from the demo store. Orders carry no delivered-at time in the demo, so delivery time is left out. */
export const adminSnapshot = sync((): import("@/lib/adminMetrics").MData => ({
  users: PERSONAS.map((p) => ({ id: p.id, name: p.name, role: p.role, createdAt: DEMO_JOINED, verification: demoVerification(p.id, p.role) })),
  orders: S.orders.map((o) => ({ id: o.id, buyerId: o.buyerId, sellerId: o.sellerId, agentId: o.agentId, status: o.status, total: o.total, currency: o.currency, createdAt: o.createdAt, updatedAt: o.createdAt, deliveryFee: o.deliveryFee ?? null })),
  sourcing: S.sourcing.requests.map((r) => ({ id: r.id, clientId: r.clientId, sourcerId: r.sourcerId, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt, currency: r.currency, quotedSourcerFeeMinor: r.quotedSourcerFeeMinor })),
  ledger: S.ledger.map((e) => ({ account: e.account, entryType: e.entryType, direction: e.direction, amountMinor: e.amountMinor, currency: e.currency, createdAt: e.createdAt })),
  withdrawals: [], activity: demoActivity(), openAccountRequests: (S.accountRequests ?? []).filter((r) => r.status === "open" || r.status === "in_review").length,
}));
export const adminListUsers = sync((f: { role?: string; search?: string } = {}): AdminUserRow[] => {
  const q = f.search?.trim().toLowerCase(); const act = demoActivity();
  return PERSONAS.filter((p) => (!f.role || p.role === f.role) && (!q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)))
    .map((p) => ({ id: p.id, name: (S.profileEdits ?? {})[p.id]?.name ?? p.name, email: p.email, role: p.role, verification: demoVerification(p.id, p.role), isAdmin: false, createdAt: DEMO_JOINED,
      ordersCount: S.orders.filter((o) => [o.buyerId, o.sellerId, o.agentId].includes(p.id)).length, lastActive: act.filter((a) => a.userId === p.id).map((a) => a.at).sort().pop() ?? null }));
});
export const adminReviewAccount = sync((userId: string, status: string, noteText: string): void => {
  if (!noteText?.trim()) fail("A note explaining the decision is required.");
  if (userId === me().id) fail("You can't review your own account.");
  const p = PERSONAS.find((x) => x.id === userId) ?? fail("Account not found.");
  if (p.role === "sourcer") fail("Sourcers are reviewed from the Sourcers page.");
  if (!["verified", "pending", "rejected", "suspended"].includes(status)) fail("Unknown status.");
  const before = demoVerification(userId, p.role); (S.accountStatus ??= {})[userId] = status;
  audit("ACCOUNT_REVIEWED", `${p.role}_profile`, userId, `${p.name}: ${before} → ${status} — ${noteText.trim()}`);
  note(userId, "order_status_change", "Your account was reviewed", `Status: ${status}. ${noteText.trim()}`);
});
export const adminListAccountRequests = sync((status?: string): AccountRequestRec[] => (S.accountRequests ?? []).filter((r) => !status || r.status === status).sort((a, b) => Number(b.status === "open" || b.status === "in_review") - Number(a.status === "open" || a.status === "in_review") || a.createdAt.localeCompare(b.createdAt)));
export const adminResolveAccountRequest = sync((id: string, status: AccountRequestRec["status"], noteText: string): void => {
  if (!["in_review", "completed", "declined"].includes(status)) fail("Status must be in review, completed or declined.");
  if (!noteText?.trim()) fail("A note for the person is required.");
  const r = (S.accountRequests ?? []).find((x) => x.id === id) ?? fail("Request not found.");
  if (r.status === "completed" || r.status === "declined") fail("This request has already been closed.");
  if (r.userId === me().id) fail("You can't decide your own request.");
  r.status = status; r.resolutionNote = noteText.trim(); r.resolvedAt = status === "in_review" ? null : nowIso();
  audit(`ACCOUNT_REQUEST_${status.toUpperCase()}`, "account_request", r.id, `${r.kind === "data_export" ? "Data export" : "Account deletion"} request from ${r.userName} → ${status} — ${noteText.trim()}`);
  note(r.userId, "order_status_change", r.kind === "data_export" ? "Your data export request" : "Your account deletion request", `Status: ${status.replace("_", " ")}. ${noteText.trim()}`);
});

// ------------------------------------------------------------------ the signed-in person's own account (demo twin of profiles / account_requests)
export const getMyAccount = sync((): { id: string; name: string; email: string | null; phone: string | null; country: string | null; role: Role; verification: string } => {
  const p = me(); const e = (S.profileEdits ?? {})[p.id] ?? {};
  return { id: p.id, name: e.name ?? p.name, email: p.email, phone: e.phone ?? null, country: e.country ?? "NG", role: p.role, verification: demoVerification(p.id, p.role) };
});
export const updateMyAccount = sync((patch: { name?: string; phone?: string | null; country?: string | null }): void => {
  if (patch.name !== undefined && patch.name.trim().length < 2) fail("Enter your name (at least 2 characters).");
  const id = me().id; const cur = (S.profileEdits ??= {})[id] ?? {};
  S.profileEdits[id] = { ...cur, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}), ...(patch.phone !== undefined ? { phone: patch.phone ?? undefined } : {}), ...(patch.country !== undefined ? { country: patch.country ?? undefined } : {}) };
});
export const listMyAccountRequests = sync((): AccountRequestRec[] => (S.accountRequests ?? []).filter((r) => r.userId === me().id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
export const createAccountRequest = sync((kind: AccountRequestRec["kind"], reason?: string): AccountRequestRec => {
  const p = me();
  if ((S.accountRequests ??= []).some((r) => r.userId === p.id && r.kind === kind && (r.status === "open" || r.status === "in_review"))) fail("You already have an open request of this kind.");
  const r: AccountRequestRec = { id: crypto.randomUUID(), userId: p.id, userName: p.name, userEmail: p.email, role: p.role, kind, status: "open", reason: reason?.trim().slice(0, 1000) || null, resolutionNote: null, createdAt: nowIso(), resolvedAt: null };
  S.accountRequests.push(r); return r;
});

export type { Role };
