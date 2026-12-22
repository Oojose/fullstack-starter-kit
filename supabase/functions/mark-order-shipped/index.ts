import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { assertTransition } from "../_shared/orderStateMachine.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";
import { assertFeeShareSettled, type FeePayer } from "../_shared/feeShare.ts";
import { buildOrderPaymentPlan, deliveryFeeSharesFunded } from "../_shared/escrowpayMultiPayee.ts";
import { toMinor } from "../_shared/settlement.ts";

async function sha256(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join(""); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sellerId = await getCallerId(req);
    const { orderId } = await req.json();
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.seller_id !== sellerId) throw new HttpError(403, "You don't have permission to update this order.");
    assertTransition(order.status, "SHIPPED");
    const feeMinor = toMinor(Number(order.delivery_fee ?? 0));
    const { data: providerRows, error: providerRowsError } = await db.from("payments")
      .select("payer_id,payee_id,amount,status,provider_last_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("provider_environment", "test")
      .eq("payment_model", "escrowpay_marketplace");
    if (providerRowsError) throw new HttpError(500, "EscrowPay payee records could not be checked. Shipping is blocked.");
    let dealAgentCommissionPct = 0;
    if (order.deal_agent_id) {
      const { data: deal, error: dealError } = await db.from("deals").select("commission_pct")
        .eq("order_id", orderId).eq("agent_id", order.deal_agent_id).limit(1).maybeSingle();
      if (dealError || !deal) throw new HttpError(409, "The deal-agent allocation could not be verified. Shipping is blocked.");
      dealAgentCommissionPct = Number(deal.commission_pct ?? 0);
    }
    let expectedPlan: ReturnType<typeof buildOrderPaymentPlan>;
    try {
      expectedPlan = buildOrderPaymentPlan({
        buyerId: order.buyer_id, sellerId: order.seller_id, total: Number(order.total),
        platformCommissionPct: Number(order.platform_commission_pct ?? 0),
        dealAgentId: order.deal_agent_id, dealAgentCommissionPct,
      });
    } catch {
      throw new HttpError(409, "The agreed order payee allocation is invalid. Shipping is blocked.");
    }
    const mainPayeeRows = (providerRows ?? []).filter((row) => {
      const metadata = row.provider_metadata && typeof row.provider_metadata === "object"
        ? row.provider_metadata as Record<string, unknown> : {};
      return metadata.payee_role !== "delivery_agent";
    });
    if (mainPayeeRows.length !== expectedPlan.payments.length) {
      throw new HttpError(409, "The saved EscrowPay payee transactions do not match every agreed order allocation. Shipping is blocked.");
    }
    for (const expected of expectedPlan.payments) {
      const matches = mainPayeeRows.filter((row) => {
        const metadata = row.provider_metadata && typeof row.provider_metadata === "object"
          ? row.provider_metadata as Record<string, unknown> : {};
        return metadata.payee_role === expected.payeeRole && metadata.payer_role === expected.payerRole && metadata.fee_payer === "payer"
          && row.payer_id === expected.payerId && row.payee_id === expected.payeeId
          && Math.round(Number(row.amount) * 100) === expected.amountMinor;
      });
      if (matches.length !== 1 || String(matches[0].provider_last_status ?? "").toLowerCase() !== "funded"
          || Math.round(Number(matches[0].provider_funded_amount ?? 0) * 100) !== expected.amountMinor
          || Number(matches[0].provider_released_amount ?? 0) !== 0 || Number(matches[0].provider_refunded_amount ?? 0) !== 0) {
        throw new HttpError(409, "Every seller, deal-agent and platform payee allocation must still be fully funded and held by EscrowPay before shipment.");
      }
    }
    const deliveryRows = (providerRows ?? []).filter((row) => {
      const metadata = row.provider_metadata && typeof row.provider_metadata === "object"
        ? row.provider_metadata as Record<string, unknown> : {};
      return metadata.payee_role === "delivery_agent";
    });
    const providerFeeFunded = feeMinor === 0 || deliveryFeeSharesFunded({
      feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
      buyerId: order.buyer_id, sellerId: order.seller_id,
      payments: deliveryRows.map((row) => ({
        payerId: row.payer_id, amount: Number(row.amount),
        payeeRole: "delivery_agent", providerLastStatus: row.provider_last_status,
        providerFundedAmount: Number(row.provider_funded_amount ?? 0),
        providerFeePayer: String((row.provider_metadata as Record<string, unknown> | null)?.fee_payer ?? ""),
        providerReleasedAmount: Number(row.provider_released_amount ?? 0),
        providerRefundedAmount: Number(row.provider_refunded_amount ?? 0),
      })),
    });
    if (!providerFeeFunded) throw new HttpError(409, "Every required delivery-fee share must be confirmed as funded by EscrowPay before shipment.");
    try {
      assertFeeShareSettled({
        feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
        paidAt: providerFeeFunded ? (order.fee_share_paid_at ?? new Date().toISOString()) : null,
      }, "ship");
    } catch (e) { throw new HttpError(409, (e as Error).message); }
    // One-time handover code: only the hash is stored; the buyer sees the code in their own app and reads it to the agent.
    const otp = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
    const shippedAt = new Date().toISOString();
    const { data: shipped, error: shipError } = await db.from("orders").update({
      status: "SHIPPED", shipped_at: shippedAt, risk_state: "normal",
      fee_share_paid_at: feeMinor > 0 ? (order.fee_share_paid_at ?? shippedAt) : order.fee_share_paid_at,
      handover_otp_hash: await sha256(`${orderId}:${otp}`),
      handover_otp_expires_at: new Date(Date.now() + 72 * 3_600_000).toISOString(),
    }).eq("id", orderId).eq("status", order.status).select("id").maybeSingle();
    if (shipError || !shipped) throw new HttpError(409, "The order changed before shipment could be recorded. Refresh and try again.");
    await recordOrderTransition({ orderId, actorUserId: sellerId, eventType: "ORDER_SHIPPED", fromStatus: order.status, toStatus: "SHIPPED",
      notify: [{ userId: order.buyer_id, title: "Order shipped — your handover code", body: `${order.item_summary} is on its way. Give this code to the transporter only when you have the goods in hand: ${otp}` }] });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
