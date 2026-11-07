import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing } from "../_shared/sourcingEngine.ts";
import { allocateSourcingSettlement } from "../_shared/sourcingSettlement.ts";
import { issueSourcingReceipts } from "../_shared/receipts.ts";

/**
 * Only the CLIENT confirms receipt. That moves the request RECEIPT_CONFIRMED -> SETTLEMENT_READY, then settles: the Sourcer is
 * reimbursed what they actually paid plus their fee, any saving returns to the client, all in ONE atomic ledger call — and the
 * request is marked SETTLED only after the money has really moved. Or the client reports a problem instead ("dispute").
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const clientId = await getCallerId(req);
    const { requestId, dispute, reason } = await req.json();
    const db = serviceClient();
    const { data: r } = await db.from("sourcing_requests").select("*").eq("id", requestId).single();
    if (!r || r.client_id !== clientId) throw new HttpError(403, "Only the client can confirm receipt.");
    if (r.status !== "DELIVERED_PENDING_RECEIPT") throw new HttpError(409, r.status === "SETTLED" || r.status === "CLOSED" ? "This request is already settled." : `This request is ${r.status} — there's nothing to confirm yet.`);

    if (dispute) {
      if (!reason?.trim()) throw new HttpError(400, "Tell us what went wrong.");
      await transitionSourcing(db, r, "DISPUTED", clientId, reason);
      await db.from("notifications").insert({ user_id: r.sourcer_id, event_type: "dispute_opened", title: "Dispute opened", body: `${r.product_type}: ${reason}. Funds are held.` });
      return jsonResponse({ ok: true, status: "DISPUTED" });
    }

    const a = allocateSourcingSettlement({
      quotedGoodsMinor: Number(r.quoted_goods_minor), actualGoodsMinor: Number(r.actual_goods_minor ?? r.quoted_goods_minor), sourcerFeeMinor: Number(r.quoted_sourcer_fee_minor ?? 0),
      deliveryFeeMinor: Number(r.quoted_delivery_fee_minor ?? 0), platformFeeMinor: Number(r.quoted_platform_fee_minor ?? 0), hasDeliveryAgent: false,
    });
    if (a.escrowMinor !== Number(r.escrow_minor)) throw new HttpError(409, "The escrow doesn't match the approved quote — not settling. Contact support.");
    const dest = (role: string) => (role === "sourcer" ? `user_available:${r.sourcer_id}` : role === "client_refund" ? `user_available:${r.client_id}` : "platform_revenue");
    await transitionSourcing(db, r, "RECEIPT_CONFIRMED", clientId, undefined, {}, { receipt_confirmed_at: new Date().toISOString() });
    await transitionSourcing(db, r, "SETTLEMENT_READY", null);
    const { error } = await db.rpc("ledger_post_batch", { p_transfers: a.lines.filter((l) => l.amountMinor > 0).map((l) => ({ from: `escrow:${r.id}`, to: dest(l.role), amount: l.amountMinor, currency: r.currency, type: l.entryType, key: `sourcing-settle:${r.id}:${l.role}`, sourcing: r.id })) });
    if (error) throw new HttpError(409, "Settlement could not be posted; no money moved. It will be retried — try again in a moment.");
    await transitionSourcing(db, r, "SETTLED", null);
    await transitionSourcing(db, r, "CLOSED", null);
    await issueSourcingReceipts(db, r, {
      actualGoodsMinor: Number(r.actual_goods_minor ?? r.quoted_goods_minor), savingMinor: a.savingMinor, sourcerFeeMinor: Number(r.quoted_sourcer_fee_minor ?? 0),
      deliveryFeeMinor: Number(r.quoted_delivery_fee_minor ?? 0), platformFeeMinor: Number(r.quoted_platform_fee_minor ?? 0), hasDeliveryAgent: false,
    });
    await db.from("notifications").insert([
      { user_id: r.sourcer_id, event_type: "payment_settled", title: "Funds released", body: `${r.product_type}: ${(a.lines.find((l) => l.role === "sourcer")!.amountMinor) / 100} ${r.currency} is now in your TES balance.` },
      ...(a.savingMinor > 0 ? [{ user_id: r.client_id, event_type: "payment_settled", title: "You saved money", body: `${r.product_type}: the goods cost less than quoted — ${a.savingMinor / 100} ${r.currency} was returned to your wallet.` }] : []),
    ]);
    return jsonResponse({ ok: true, status: "CLOSED", savingMinor: a.savingMinor });
  } catch (e) { return errorResponse(e); }
});
