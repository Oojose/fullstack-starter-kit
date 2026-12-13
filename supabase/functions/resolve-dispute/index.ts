import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { allocateDisputeResolution, toMinor } from "../_shared/settlement.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { parseAdminRequirement } from "../_shared/mfa.ts";
import { issueDisputeReceipts } from "../_shared/receipts.ts";

/**
 * Platform admin resolves a DISPUTED order. `sellerPercent` 0..100 decides how the post-fee pool is
 * split (100 = release to seller, 0 = full refund to buyer). Allocation policy lives in
 * settlement.ts#allocateDisputeResolution and is conservation-tested; the write is atomic via
 * execute_settlement(). Every resolution requires a written note for the audit trail.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const adminId = await getCallerId(req);
    const { orderId, sellerPercent, note } = await req.json();
    if (typeof sellerPercent !== "number" || !Number.isFinite(sellerPercent) || sellerPercent < 0 || sellerPercent > 100) throw new HttpError(400, "sellerPercent must be between 0 and 100.");
    if (!note || !String(note).trim()) throw new HttpError(400, "A resolution note is required.");

    const db = serviceClient();
    const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", adminId).single();
    if (!admin?.is_platform_admin) throw new HttpError(403, "Only platform admins can resolve disputes.");
    await requireMfa(req, db, adminId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));   // deciding where escrowed money goes needs the second step

    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.status !== "DISPUTED") throw new HttpError(409, `This order is ${order.status} — there is no open dispute to resolve.`);

    // Never use TES's legacy internal-ledger allocation for a provider-split payment.
    // A provider refund must be a separately approved, reconciled provider operation.
    const { data: marketplacePayment } = await db.from("payments")
      .select("id,payment_model").eq("order_id", orderId)
      .in("payment_model", ["paystack_marketplace_split", "escrowpay_marketplace"]).maybeSingle();
    if (marketplacePayment) {
      throw new HttpError(409, "This order uses provider-held escrow. Internal TES ledger settlement is prohibited; use the guarded provider release/refund workflow after sandbox payout semantics are validated.");
    }

    const feeMinor = toMinor(Number(order.delivery_fee ?? 0));
    const buyerShare = order.fee_payer === "buyer_pays" ? feeMinor : order.fee_payer === "split" ? Math.floor(feeMinor / 2) : 0;
    const escrowMinor = toMinor(Number(order.total)) + buyerShare;
    const sellerBps = Math.round(sellerPercent * 100);
    const a = allocateDisputeResolution({ escrowMinor, deliveryFeeMinor: order.agent_id ? feeMinor : 0, sellerBps, commissionBps: Math.round(Number(order.platform_commission_pct) * 100) });

    const lines = [
      ...(a.buyerMinor > 0 ? [{ role: "buyer", payee_id: order.buyer_id, amount_minor: a.buyerMinor }] : []),
      ...(a.sellerMinor > 0 ? [{ role: "seller", payee_id: order.seller_id, amount_minor: a.sellerMinor }] : []),
      ...(a.agentMinor > 0 && order.agent_id ? [{ role: "agent", payee_id: order.agent_id, amount_minor: a.agentMinor }] : []),
      { role: "platform", payee_id: null, amount_minor: a.platformMinor },
    ];
    const finalStatus = sellerBps === 0 ? "REFUNDED" : "SETTLED";
    const { error } = await db.rpc("execute_settlement", { p_order_id: orderId, p_reason: "dispute_resolved", p_escrow_minor: escrowMinor, p_lines: lines, p_final_status: finalStatus });
    if (error) throw new HttpError(409, `Resolution could not be completed: ${error.message}`);

    await issueDisputeReceipts(db, order, escrowMinor, a);   // itemised receipts for each party; never fails the decision
    await db.from("audit_log").insert({ actor_user_id: adminId, action: "DISPUTE_RESOLVED", entity_type: "order", entity_id: orderId, after_state: { sellerPercent, note, allocation: a } });
    await recordOrderTransition({
      orderId, actorUserId: adminId, eventType: "DISPUTE_RESOLVED", fromStatus: "DISPUTED", toStatus: finalStatus,
      notify: [
        { userId: order.buyer_id, title: "Dispute resolved", body: `${order.item_summary}: ${a.buyerMinor / 100} ${order.currency} returned to you. ${note}` },
        { userId: order.seller_id, title: "Dispute resolved", body: `${order.item_summary}: ${a.sellerMinor / 100} ${order.currency} released to you. ${note}` },
      ],
    });
    return jsonResponse({ ok: true, finalStatus, allocation: a });
  } catch (e) { return errorResponse(e); }
});
