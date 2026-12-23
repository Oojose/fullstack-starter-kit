import { buildDisputeReceipts, buildReceipts, buildSourcingReceipts, buildSourcingRefundReceipts, receiptAddsUp, receiptTotalLabel, type FeeWaiver, type ReceiptDraft, type ReceiptLine, type ReceiptRole } from "./fees.ts";
import type { ContractAllocation } from "./allocation.ts";
import type { DisputeResult, FeePayer } from "./settlement.ts";
import { emailConfig, sendEmail } from "./emailProvider.ts";
import { receiptEmail } from "./receiptEmail.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
/** After this many failed email attempts the receipt stays available in the app but is no longer re-sent. */
export const MAX_RECEIPT_EMAIL_ATTEMPTS = 5;

export interface SettledOrder {
  id: string; buyer_id: string; seller_id: string; agent_id: string | null; deal_agent_id: string | null;
  currency: string; total: number | string; delivery_fee: number | string | null; fee_payer: string | null;
  platform_commission_pct: number | string; fee_waiver: string | null;
}

/**
 * Writes one itemised receipt per party for a settled order, then emails them. Called by settleOrder AFTER the ledger has been posted, and never allowed to
 * fail the settlement: the caller catches. Safe to call twice (a retried settlement) — a party who already has a receipt for the order is skipped.
 * `alloc` is the exact allocation that was posted, so a receipt cannot show money the ledger did not move.
 */
export async function issueReceipts(db: Db, order: SettledOrder, alloc: ContractAllocation, dealAgentBps: number): Promise<void> {
  const drafts = buildReceipts({
    dealValueMinor: Math.round(Number(order.total) * 100), deliveryFeeMinor: Math.round(Number(order.delivery_fee ?? 0) * 100), feePayer: (order.fee_payer ?? "seller_pays") as FeePayer,
    commissionBps: Math.round(Number(order.platform_commission_pct) * 100), dealAgentBps, feeWaiver: (order.fee_waiver as FeeWaiver | null) ?? null, allocation: alloc,
    parties: { buyerId: order.buyer_id, sellerId: order.seller_id, deliveryAgentId: order.agent_id, dealAgentId: order.deal_agent_id },
  });
  await storeReceipts(db, { orderId: order.id }, order.currency, drafts, order.fee_waiver);
}

/** What a receipt belongs to: an order or a sourcing request. */
export type ReceiptSubject = { orderId: string; sourcingRequestId?: never } | { sourcingRequestId: string; orderId?: never };

/**
 * Saves drafts as receipts (one per person per subject; a person who already has one is skipped, so a retried settlement is harmless) and emails them.
 * A draft that does not add up is refused rather than shown: a receipt must never claim money the ledger did not move.
 */
async function storeReceipts(db: Db, subject: ReceiptSubject, currency: string, drafts: ReceiptDraft[], feeWaiver: string | null = null): Promise<void> {
  const column = subject.orderId ? "order_id" : "sourcing_request_id"; const subjectId = (subject.orderId ?? subject.sourcingRequestId)!;
  const { data: existing } = await db.from("receipts").select("user_id, role").eq(column, subjectId);
  const have = new Set((existing ?? []).map((r: { user_id: string; role: string }) => `${r.user_id}:${r.role}`));
  for (const d of drafts) {
    if (have.has(`${d.userId}:${d.role}`)) continue;
    if (!receiptAddsUp(d)) { console.error("receipt does not add up; not issued", subjectId, d.role); continue; }
    const { data: no, error: noErr } = await db.rpc("next_receipt_no");
    if (noErr || !no) { console.error("receipt number unavailable", subjectId, d.role); continue; }
    const { error } = await db.from("receipts").insert({
      receipt_no: no, [column]: subjectId, user_id: d.userId, role: d.role, currency, lines: d.lines, total_minor: d.totalMinor, fee_waiver: feeWaiver,
    });
    if (error && error.code !== "23505") console.error("receipt could not be saved", subjectId, d.role, error.code);   // 23505 = issued concurrently: fine
  }
  await emailPendingReceipts(db, subject);
}

/** Never throws: the money has already moved, so a receipt problem must not fail or undo the decision. Logs and carries on. */
async function neverFail(what: string, subjectId: string, work: () => Promise<void>): Promise<void> {
  try { await work(); } catch (e) { console.error(`${what} receipts could not be issued`, subjectId, e instanceof Error ? e.message : "unknown"); }
}

/** After an admin or jury decision on an order: receipts for the buyer, the seller (if they received anything) and the transporter. */
export function issueDisputeReceipts(db: Db, order: { id: string; buyer_id: string; seller_id: string; agent_id: string | null; currency: string; platform_commission_pct: number | string }, escrowMinor: number, allocation: DisputeResult): Promise<void> {
  return neverFail("dispute", order.id, () => storeReceipts(db, { orderId: order.id }, order.currency, buildDisputeReceipts({
    escrowMinor, allocation, commissionBps: Math.round(Number(order.platform_commission_pct) * 100), parties: { buyerId: order.buyer_id, sellerId: order.seller_id, deliveryAgentId: order.agent_id },
  })));
}

interface SourcingRequestRow { id: string; client_id: string; sourcer_id: string; currency: string }

/** A sourcing request that completed normally. */
export function issueSourcingReceipts(db: Db, r: SourcingRequestRow, a: { actualGoodsMinor: number; savingMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; platformFeeMinor: number; hasDeliveryAgent: boolean }): Promise<void> {
  return neverFail("sourcing", r.id, () => storeReceipts(db, { sourcingRequestId: r.id }, r.currency, buildSourcingReceipts({ ...a, parties: { clientId: r.client_id, sourcerId: r.sourcer_id } })));
}

/** A sourcing request that ended with money going back to the client: a decision by TES or a jury (some to the Sourcer) or a full refund (`sourcerMinor` 0). */
export function issueSourcingRefundReceipts(
  db: Db, r: SourcingRequestRow, escrowMinor: number, sourcerMinor: number, clientMinor: number,
  deliveryAgentMinor = 0, deliveryAgentId: string | null = null,
): Promise<void> {
  return neverFail("sourcing refund", r.id, () => storeReceipts(db, { sourcingRequestId: r.id }, r.currency, buildSourcingRefundReceipts({
    escrowMinor, sourcerMinor, clientMinor, deliveryAgentMinor,
    parties: { clientId: r.client_id, sourcerId: r.sourcer_id, deliveryAgentId },
  })));
}

interface ReceiptRow {
  id: string; receipt_no: string; order_id: string | null; sourcing_request_id: string | null; user_id: string; role: ReceiptRole; currency: string; lines: ReceiptLine[]; total_minor: number;
  issued_at: string; email_attempts: number;
}

/**
 * Sends receipts that have not been emailed yet. Called straight after issuing (for that order) and by the scheduled notification worker (for everything,
 * which is the retry). A receipt is claimed by bumping email_attempts only while it is still unsent, so overlapping runs never send twice; the provider
 * also gets an idempotency key. Without an email provider configured nothing is attempted and nothing is counted against the receipt.
 */
export async function emailPendingReceipts(db: Db, opts: { orderId?: string; sourcingRequestId?: string; limit?: number } = {}): Promise<{ sent: number; failed: number; skipped: number }> {
  const out = { sent: 0, failed: 0, skipped: 0 };
  const cfg = emailConfig();
  if (!cfg) return out;
  let q = db.from("receipts").select("id, receipt_no, order_id, sourcing_request_id, user_id, role, currency, lines, total_minor, issued_at, email_attempts")
    .is("emailed_at", null).lt("email_attempts", MAX_RECEIPT_EMAIL_ATTEMPTS).order("issued_at").limit(opts.limit ?? 25);
  if (opts.orderId) q = q.eq("order_id", opts.orderId);
  if (opts.sourcingRequestId) q = q.eq("sourcing_request_id", opts.sourcingRequestId);
  const { data: rows } = await q;
  const appUrl = (Deno.env.get("PUBLIC_APP_URL") ?? "").trim() || null;
  for (const r of (rows ?? []) as ReceiptRow[]) {
    const { data: claimed } = await db.from("receipts").update({ email_attempts: r.email_attempts + 1 }).eq("id", r.id).is("emailed_at", null).eq("email_attempts", r.email_attempts).select("id").maybeSingle();
    if (!claimed) { out.skipped++; continue; }
    const fail = async (reason: string, permanent: boolean) => {
      await db.from("receipts").update({ last_email_error: reason, ...(permanent ? { email_attempts: MAX_RECEIPT_EMAIL_ATTEMPTS } : {}) }).eq("id", r.id);
      out.failed++;
    };
    const { data: userRes } = await db.auth.admin.getUserById(r.user_id);
    const to = userRes?.user?.email as string | undefined;
    if (!to) { await fail("This account has no email address; the receipt is in the app.", true); continue; }
    const isSourcing = r.sourcing_request_id !== null;
    const { data: subject } = isSourcing
      ? await db.from("sourcing_requests").select("product_type").eq("id", r.sourcing_request_id).single()
      : await db.from("orders").select("item_summary").eq("id", r.order_id).single();
    const subjectId = (r.sourcing_request_id ?? r.order_id)!;
    const mail = receiptEmail({
      receiptNo: r.receipt_no, role: r.role, currency: r.currency, lines: r.lines, totalMinor: Number(r.total_minor), totalLabel: receiptTotalLabel(r.role, r.lines),
      itemSummary: (isSourcing ? subject?.product_type : subject?.item_summary) ?? (isSourcing ? "Your sourcing request" : "Your order"), orderRef: subjectId.slice(0, 8).toUpperCase(),
      subjectLabel: isSourcing ? "Sourcing request" : "Order", issuedAt: r.issued_at, appUrl,
    });
    const res = await sendEmail(cfg, { to, ...mail, idempotencyKey: `tes-receipt-${r.id}` });
    if (res.ok) { await db.from("receipts").update({ emailed_at: new Date().toISOString(), last_email_error: null }).eq("id", r.id); out.sent++; }
    else await fail(res.reason, res.permanent);
  }
  return out;
}
