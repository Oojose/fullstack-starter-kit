import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing } from "../_shared/sourcingEngine.ts";
import { allocateSourcing } from "../_shared/allocation.ts";

/** Client approves the LATEST quote. The total must be covered by funds already reserved — otherwise they must top up first. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const clientId = await getCallerId(req);
    const { requestId, quoteId } = await req.json();
    const db = serviceClient();
    const { data: r } = await db.from("sourcing_requests").select("*").eq("id", requestId).single();
    if (!r || r.client_id !== clientId) throw new HttpError(403, "Only the client can approve a quote.");
    if (!["QUOTE_READY", "CLIENT_APPROVAL_REQUIRED"].includes(r.status)) throw new HttpError(409, `This request is ${r.status} — there's no quote to approve.`);
    const { data: latest } = await db.from("sourcing_quotes").select("*").eq("request_id", requestId).order("version", { ascending: false }).limit(1).single();
    if (!latest || latest.id !== quoteId) throw new HttpError(409, "A newer quote exists — review the latest one.");
    if (latest.expires_at && new Date(latest.expires_at) < new Date()) throw new HttpError(409, "This quote has expired.");
    const a = allocateSourcing({ goodsCostMinor: Number(latest.goods_cost_minor), sourcerFeeMinor: Number(latest.sourcer_fee_minor), deliveryFeeMinor: Number(latest.delivery_fee_minor), platformFeeMinor: Number(latest.platform_fee_minor), chargesMinor: Number(latest.charges_minor) });
    if (a.clientTotalMinor > Number(r.reserved_minor)) {
      const { data: bal } = await db.from("wallet_balances").select("available_minor").eq("user_id", clientId).eq("currency", r.currency).maybeSingle();
      const gap = a.clientTotalMinor - Number(r.reserved_minor);
      if (Number(bal?.available_minor ?? 0) < gap) throw new HttpError(402, `The quote is higher than your reserved funds. Top up at least ${gap / 100} ${r.currency} to approve it.`);
      const { error } = await db.rpc("ledger_post_transfer", { p_from: `user_available:${clientId}`, p_to: `user_reserved:${clientId}`, p_amount: gap, p_currency: r.currency, p_type: "wallet_reservation", p_key: `reserve-topup:${r.id}:${latest.version}`, p_sourcing: r.id });
      if (error) throw new HttpError(402, "Could not reserve the extra amount.");
      r.reserved_minor = a.clientTotalMinor;
    }
    if (r.status === "QUOTE_READY") await transitionSourcing(db, r, "CLIENT_APPROVAL_REQUIRED", clientId);
    const { error: accErr } = await db.from("sourcing_quote_responses").insert({ quote_id: quoteId, responder_id: clientId, decision: "accepted", snapshot: { allocation: a, version: latest.version } });
    if (accErr) throw new HttpError(409, "This quote was already accepted.");
    const { error: escErr } = await db.rpc("ledger_post_transfer", { p_from: `user_reserved:${clientId}`, p_to: `escrow:${r.id}`, p_amount: a.clientTotalMinor, p_currency: r.currency, p_type: "escrow_reservation", p_key: `escrow:${r.id}`, p_sourcing: r.id });
    if (escErr) throw new HttpError(409, "Funds could not be moved to escrow.");
    const surplus = Number(r.reserved_minor) - a.clientTotalMinor;
    if (surplus > 0) await db.rpc("ledger_post_transfer", { p_from: `user_reserved:${clientId}`, p_to: `user_available:${clientId}`, p_amount: surplus, p_currency: r.currency, p_type: "reservation_release", p_key: `release-surplus:${r.id}`, p_sourcing: r.id });
    await db.from("wallet_reservations").update({ status: "consumed", closed_at: new Date().toISOString() }).eq("sourcing_request_id", r.id).eq("status", "active");
    await transitionSourcing(db, r, "FUNDED", clientId, undefined, { quoteId, clientTotalMinor: a.clientTotalMinor }, { quoted_goods_minor: Number(latest.goods_cost_minor), quoted_sourcer_fee_minor: Number(latest.sourcer_fee_minor), quoted_delivery_fee_minor: Number(latest.delivery_fee_minor), quoted_platform_fee_minor: Number(latest.platform_fee_minor) + Number(latest.charges_minor ?? 0), escrow_minor: a.clientTotalMinor });
    await db.from("audit_log").insert({ actor_user_id: clientId, action: "SOURCER_QUOTE_ACCEPTED", entity_type: "sourcing_request", entity_id: r.id, after_state: { version: latest.version } });
    await db.from("notifications").insert({ user_id: r.sourcer_id, event_type: "order_status_change", title: "Quote approved and funded", body: `${r.product_type}: you can start procurement. Remember: you pay the market seller — TES does not.` });
    return jsonResponse({ ok: true, clientTotalMinor: a.clientTotalMinor, sourcerOwesExternalSellerMinor: a.sourcerOwesExternalSellerMinor });
  } catch (e) { return errorResponse(e); }
});
