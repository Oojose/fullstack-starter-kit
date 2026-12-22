import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing } from "../_shared/sourcingEngine.ts";

/** Either side proposes/counters a quote. Quotes are append-only: the whole negotiation history is kept, not just the final price. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const q = await req.json();
    const db = serviceClient();
    const { data: r } = await db.from("sourcing_requests").select("*").eq("id", q.requestId).single();
    if (!r) throw new HttpError(404, "Request not found.");
    const role = r.sourcer_id === userId ? "sourcer" : r.client_id === userId ? "client" : null;
    if (!role) throw new HttpError(403, "You're not part of this request.");
    if (role === "client" && r.bargaining_mode === "sourcer") throw new HttpError(403, "You chose to let the Sourcer negotiate.");
    if (role === "sourcer" && r.bargaining_mode === "client") throw new HttpError(403, "The client chose to negotiate themselves.");
    if (!["SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING", "QUOTE_READY"].includes(r.status)) throw new HttpError(409, `A quote can't be proposed while the request is ${r.status}.`);
    const amounts = ["goodsCostMinor", "sourcerFeeMinor", "deliveryFeeMinor", "platformFeeMinor", "chargesMinor"].map((k) => Number(q[k] ?? 0));
    if (amounts.some((n) => !Number.isSafeInteger(n) || n < 0)) throw new HttpError(400, "Amounts must be whole minor units.");
    const { data: result, error } = await db.rpc("submit_sourcing_quote_atomic", {
      p_request_id: r.id,
      p_actor_id: userId,
      p_proposer_role: role,
      p_goods_cost_minor: amounts[0],
      p_sourcer_fee_minor: amounts[1],
      p_delivery_fee_minor: amounts[2],
      p_platform_fee_minor: amounts[3],
      p_charges_minor: amounts[4],
      p_quantity: q.quantity ?? null,
      p_delivery_terms: q.deliveryTerms ?? null,
      p_quality_terms: q.qualityTerms ?? null,
      p_seller_terms: q.sellerTerms ?? null,
      p_expires_at: q.expiresAt ?? null,
    });
    if (error || !result || typeof result.quote_id !== "string") {
      throw new HttpError(409, "The request changed while this quote was being submitted. Refresh and try again.");
    }
    const quote = { id: result.quote_id, version: Number(result.version) };
    await db.from("notifications").insert({ user_id: role === "sourcer" ? r.client_id : r.sourcer_id, event_type: "order_status_change", title: "Quote updated", body: `${r.product_type}: a new quote (v${quote.version}) is waiting for you.` });
    return jsonResponse({ ok: true, quoteId: quote.id, version: quote.version });
  } catch (e) { return errorResponse(e); }
});
