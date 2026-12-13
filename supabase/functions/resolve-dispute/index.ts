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
    if (marketplacePayment?.payment_model === "escrowpay_marketplace") {
      if (Number(order.delivery_fee ?? 0) > 0 || order.agent_id || order.deal_agent_id) {
        throw new HttpError(409, "This order has additional delivery or agent allocations that are not supported by this provider dispute split. Keep funds held and escalate for manual provider review.");
      }
      const base = Deno.env.get("SUPABASE_URL");
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
      const authorization = req.headers.get("Authorization");
      if (!base || !anonKey || !authorization) throw new HttpError(503, "Provider resolution could not be started.");

      // EscrowPay deducts the snapshotted marketplace commission from the amount released.
      // Allocate the gross seller portion so the provider's commission deduction yields the
      // intended net seller amount; refund the buyer's remaining share from escrow_held.
      const escrowMinor = toMinor(Number(order.total));
      const sellerBps = Math.round(sellerPercent * 100);
      const allocation = allocateDisputeResolution({
        escrowMinor, deliveryFeeMinor: 0, sellerBps,
        commissionBps: Math.round(Number(order.platform_commission_pct) * 100),
      });
      const sellerReleaseMinor = allocation.sellerMinor + allocation.platformMinor;
      const buyerRefundMinor = allocation.buyerMinor;
      if (sellerReleaseMinor + buyerRefundMinor !== escrowMinor) throw new HttpError(409, "Provider dispute allocation failed its conservation check.");

      if (buyerRefundMinor > 0) {
        const { data: approved } = await db.from("marketplace_refund_requests").select("id")
          .eq("order_id", orderId).eq("payment_id", marketplacePayment.id)
          .eq("status", "approved_for_provider_refund").limit(1).maybeSingle();
        if (!approved) {
          const { error: requestError } = await db.from("marketplace_refund_requests").insert({
            order_id: orderId, payment_id: marketplacePayment.id, requested_by: order.buyer_id,
            reason: String(note).trim(), evidence: [], status: "approved_for_provider_refund",
            reviewed_by: adminId, review_note: String(note).trim(), requested_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          if (requestError) throw new HttpError(409, "The approved refund decision could not be recorded.");
        }
      }
      await db.from("orders").update({
        marketplace_resolution_status: buyerRefundMinor > 0 ? "approved_for_provider_refund" : "closed_no_refund",
      }).eq("id", orderId).eq("status", "DISPUTED");

      const providerOperations: Record<string, unknown> = {};
      if (sellerReleaseMinor > 0) {
        const response = await fetch(`${base}/functions/v1/escrowpay-marketplace`, {
          method: "POST",
          headers: { Authorization: authorization, apikey: anonKey, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "admin_release", orderId, amountMinor: sellerReleaseMinor }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new HttpError(response.status, typeof result.error === "string" ? result.error : "EscrowPay has not confirmed the seller release.");
        providerOperations.release = result;
      }
      if (buyerRefundMinor > 0) {
        const response = await fetch(`${base}/functions/v1/escrowpay-marketplace`, {
          method: "POST",
          headers: { Authorization: authorization, apikey: anonKey, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "refund", orderId, amountMinor: buyerRefundMinor }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new HttpError(response.status, typeof result.error === "string" ? result.error : "EscrowPay has not confirmed the buyer refund.");
        providerOperations.refund = result;
      }
      const finalStatus = sellerPercent === 0 ? "REFUNDED" : sellerPercent === 100 ? "SETTLED" : "RESOLVED";
      await db.from("audit_log").insert({
        actor_user_id: adminId, action: "ESCROWPAY_DISPUTE_RESOLVED", entity_type: "order", entity_id: orderId,
        after_state: { sellerPercent, note, allocation, provider: providerOperations },
      });
      await recordOrderTransition({
        orderId, actorUserId: adminId, eventType: "DISPUTE_RESOLVED", fromStatus: "DISPUTED", toStatus: finalStatus,
        notify: [
          { userId: order.buyer_id, title: "Dispute resolved", body: `${order.item_summary}: EscrowPay confirmed ${buyerRefundMinor / 100} NGN returned to your original paying bank account.` },
          { userId: order.seller_id, title: "Dispute resolved", body: `${order.item_summary}: EscrowPay confirmed ${allocation.sellerMinor / 100} NGN payable to your verified bank account.` },
        ],
      });
      return jsonResponse({ ok: true, finalStatus, allocation, provider: providerOperations });
    }
    if (marketplacePayment?.payment_model === "paystack_marketplace_split") {
      throw new HttpError(409, "This historical Paystack order cannot be settled through the TES internal ledger. It requires manual provider reconciliation.");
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
