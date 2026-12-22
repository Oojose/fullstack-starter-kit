import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { assertTransition } from "../_shared/orderStateMachine.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";
import { assertFeeShareSettled, type FeePayer } from "../_shared/feeShare.ts";
import { deliveryFeeSharesFunded } from "../_shared/escrowpayMultiPayee.ts";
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
    let providerFeeFunded = feeMinor === 0;
    if (feeMinor > 0) {
      const { data: feeRows, error: feeRowsError } = await db.from("payments")
        .select("payer_id,amount,status,provider_last_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
        .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("provider_environment", "test")
        .eq("payment_model", "escrowpay_marketplace");
      if (feeRowsError) throw new HttpError(500, "Delivery-fee provider records could not be checked. Shipping is blocked.");
      const deliveryRows = (feeRows ?? []).filter((row) =>
        row.provider_metadata && typeof row.provider_metadata === "object"
          && (row.provider_metadata as Record<string, unknown>).payee_role === "delivery_agent"
      );
      providerFeeFunded = deliveryFeeSharesFunded({
        feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
        buyerId: order.buyer_id, sellerId: order.seller_id,
        payments: deliveryRows.map((row) => ({
          payerId: row.payer_id, amount: Number(row.amount),
          payeeRole: String((row.provider_metadata as Record<string, unknown>).payee_role ?? ""),
          providerLastStatus: row.provider_last_status,
          providerFundedAmount: Number(row.provider_funded_amount ?? 0),
          providerReleasedAmount: Number(row.provider_released_amount ?? 0),
          providerRefundedAmount: Number(row.provider_refunded_amount ?? 0),
        })),
      });
      if (!providerFeeFunded) throw new HttpError(409, "Every required delivery-fee share must be confirmed as funded by EscrowPay before shipment.");
    }
    try {
      assertFeeShareSettled({
        feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
        paidAt: providerFeeFunded ? (order.fee_share_paid_at ?? new Date().toISOString()) : null,
      }, "ship");
    } catch (e) { throw new HttpError(409, (e as Error).message); }
    // One-time handover code: only the hash is stored; the buyer sees the code in their own app and reads it to the agent.
    const otp = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, "0");
    await db.from("orders").update({ status: "SHIPPED", shipped_at: new Date().toISOString(), risk_state: "normal", handover_otp_hash: await sha256(`${orderId}:${otp}`), handover_otp_expires_at: new Date(Date.now() + 72 * 3_600_000).toISOString() }).eq("id", orderId);
    await recordOrderTransition({ orderId, actorUserId: sellerId, eventType: "ORDER_SHIPPED", fromStatus: order.status, toStatus: "SHIPPED",
      notify: [{ userId: order.buyer_id, title: "Order shipped — your handover code", body: `${order.item_summary} is on its way. Give this code to the transporter only when you have the goods in hand: ${otp}` }] });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
