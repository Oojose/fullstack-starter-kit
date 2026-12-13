import { serviceClient, HttpError } from "./client.ts";
import { toMinor, type FeePayer } from "./settlement.ts";
import { allocateContract } from "./allocation.ts";
import { assertFeeShareSettled } from "./feeShare.ts";
import { recordOrderTransition } from "./orderHelpers.ts";
import type { ReleaseReason } from "./inspection.ts";
import { tryAutoPayout } from "./autoPayout.ts";
import { issueReceipts } from "./receipts.ts";

/** The ONE place funds are released. Called by buyer receipt confirmation, early release, and the expiry scheduler.
 *  Allocation is computed by the tested pure engine; execute_settlement() re-checks conservation and posts the ledger atomically. */
export async function settleOrder(orderId: string, reason: ReleaseReason | "dispute_resolved", actorUserId: string | null) {
  const db = serviceClient();
  const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
  if (!order) throw new HttpError(404, "Order not found.");
  const { data: providerPayments } = await db.from("payments").select("payment_model,provider_name").eq("order_id", orderId);
  const providerHeld = (providerPayments ?? []).some((p: { payment_model: string | null; provider_name: string | null }) =>
    p.provider_name === "paystack" || p.provider_name === "escrowpay" ||
    p.payment_model === "escrowpay_marketplace" || p.payment_model === "paystack_marketplace_split");
  if (providerHeld) {
    throw new HttpError(409, "This order is funded through a payment provider. TES internal-ledger settlement is blocked; provider reconciliation and an approved provider release are required.");
  }
  const feeMinor = toMinor(Number(order.delivery_fee ?? 0));
  try { assertFeeShareSettled({ feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer, paidAt: order.fee_share_paid_at }, "settle"); }
  catch (e) { throw new HttpError(409, (e as Error).message); }

  let dealAgentBps = 0;
  if (order.deal_agent_id) {
    const { data: deal } = await db.from("deals").select("commission_pct").eq("order_id", orderId).maybeSingle();
    dealAgentBps = Math.round(Number(deal?.commission_pct ?? 0) * 100);
  }
  const alloc = allocateContract({
    dealValueMinor: toMinor(Number(order.total)), deliveryFeeMinor: feeMinor, feePayer: (order.fee_payer ?? "seller_pays") as FeePayer,
    platformBps: Math.round(Number(order.platform_commission_pct) * 100), // snapshot on the order, never re-read from config
    dealAgentBps, hasDealAgent: Boolean(order.deal_agent_id), hasDeliveryAgent: Boolean(order.agent_id),
  });
  const payee: Record<string, string | null> = { seller: order.seller_id, deal_agent: order.deal_agent_id, delivery_agent: order.agent_id, platform: null };
  const lines = alloc.lines.map((l) => ({ role: l.role, payee_id: payee[l.role] ?? "", amount_minor: l.amountMinor }));

  const { error } = await db.rpc("execute_settlement", { p_order_id: orderId, p_reason: reason, p_escrow_minor: alloc.escrowMinor, p_lines: lines });
  if (error) throw new HttpError(409, `Settlement could not be completed: ${error.message}`);

  const sellerMinor = alloc.lines.find((l) => l.role === "seller")?.amountMinor ?? 0;
  await recordOrderTransition({
    orderId, actorUserId, eventType: reason === "window_expired" ? "INSPECTION_EXPIRED_SETTLED" : reason === "receipt_confirmed" ? "RECEIPT_SETTLED" : "INSPECTION_AGREED_SETTLED",
    fromStatus: order.status, toStatus: "SETTLED",
    notify: [
      { userId: order.seller_id, title: "Funds released", body: `${order.item_summary}: ${sellerMinor / 100} ${order.currency} is now in your TES balance.` },
      { userId: order.buyer_id, title: "Order settled", body: "Funds have been released under the agreed contract terms." },
      ...(order.deal_agent_id ? [{ userId: order.deal_agent_id, title: "Commission allocated", body: `${order.item_summary}: your commission was added to your balance.` }] : []),
      ...(order.agent_id ? [{ userId: order.agent_id, title: "Delivery completed", body: "Your delivery fee was added to your balance." }] : []),
    ],
  });

  // Itemised receipts for every party, emailed to each. The money has already moved, so this must never fail the settlement.
  try { await issueReceipts(db, order, alloc, dealAgentBps); }
  catch (e) { console.error("receipts could not be issued", orderId, e); }

  // The delivery fee now sits in the transporter's wallet. If they are set up for it, send it to their bank account too — automatically, and never at settlement's expense.
  const agentLine = alloc.lines.find((l) => l.role === "delivery_agent");
  if (order.agent_id && agentLine && agentLine.amountMinor > 0) {
    try { await tryAutoPayout(db, { orderId, agentId: order.agent_id, amountMinor: agentLine.amountMinor, currency: order.currency }); }
    catch (e) { console.error("auto payout could not start", orderId, e); }
  }
  return { ...alloc, sellerMinor };
}
