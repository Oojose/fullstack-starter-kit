import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing } from "../_shared/sourcingEngine.ts";
import { purchaseEvidenceProblem, evidenceFileProblem, type EvidenceItem } from "../_shared/collaboration.ts";

/**
 * The SOURCER moves a funded request along: start buying -> record what they actually paid -> arrange delivery -> in transit ->
 * delivered. Every step is validated by the pure state machine and logged. The Sourcer can NEVER confirm receipt or settle:
 * only the client's confirmation triggers provider releases. Procurement failure refunds each funded EscrowPay payee transaction,
 * then mirrors the confirmed provider refund in the internal ledger.
 */
const ACTIONS = ["start_procurement", "record_purchase", "procurement_failed", "arrange_delivery", "in_transit", "mark_delivered"] as const;
type Action = (typeof ACTIONS)[number];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sourcerId = await getCallerId(req);
    const b = await req.json();
    const action = b.action as Action;
    if (!ACTIONS.includes(action)) throw new HttpError(400, `action must be one of: ${ACTIONS.join(", ")}.`);
    const db = serviceClient();
    const { data: r } = await db.from("sourcing_requests").select("*").eq("id", b.requestId).single();
    if (!r) throw new HttpError(404, "Request not found.");
    if (r.sourcer_id !== sourcerId) throw new HttpError(403, "Only the Sourcer on this request can update it.");

    if (action === "start_procurement") {
      const authorization = req.headers.get("Authorization");
      const url = Deno.env.get("SUPABASE_URL");
      const anon = Deno.env.get("SUPABASE_ANON_KEY");
      if (!authorization || !url || !anon) throw new HttpError(503, "EscrowPay sourcing reconciliation is not configured.");
      const response = await fetch(url + "/functions/v1/escrowpay-sourcing", {
        method: "POST",
        headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reconcile_request", requestId: r.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.allFunded !== true || result.needsReview === true) {
        throw new HttpError(409, "Every approved EscrowPay payee transaction must still be fully funded and free of provider holds before procurement can begin.");
      }
      const { data: latestRequest, error: latestRequestError } = await db.from("sourcing_requests").select("*").eq("id", r.id).maybeSingle();
      if (latestRequestError || !latestRequest || latestRequest.status !== "FUNDED") {
        throw new HttpError(409, "The sourcing request is not in the funded state. Refresh before starting procurement.");
      }
      await transitionSourcing(db, latestRequest, "PROCUREMENT_IN_PROGRESS", sourcerId);
    }
    else if (action === "record_purchase") {
      const amountMinor = Math.round(Number(b.amountMinor));
      if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new HttpError(400, "Enter what you actually paid.");
      if (amountMinor > Number(r.quoted_goods_minor ?? 0)) throw new HttpError(409, "What you paid is higher than the approved quote. Ask the client for a revised quote first — you can't charge more than they approved.");
      if (!b.sellerName?.trim()) throw new HttpError(400, "Record who you bought from.");
      if (!["cash", "bank_transfer", "pos", "other"].includes(b.paymentMethod)) throw new HttpError(400, "Choose how you paid the seller.");
      const evidence = (b.evidence ?? []) as EvidenceItem[];
      for (const e of evidence) {
        if (e.storagePath && !e.storagePath.startsWith(`${r.id}/`)) throw new HttpError(400, "An attached file doesn't belong to this request.");
        if (e.mime) { const fp = evidenceFileProblem({ name: e.fileName ?? "", mime: e.mime, sizeBytes: e.sizeBytes ?? 0 }); if (fp) throw new HttpError(400, fp); }
      }
      const proof = purchaseEvidenceProblem(b.paymentMethod, evidence, b.receiptNumber, b.notes); if (proof) throw new HttpError(400, proof);
      // Reusable directory: one entry per (Sourcer, name) — the same stall isn't re-typed on every purchase.
      const sName = b.sellerName.trim();
      const { data: existing } = await db.from("external_sellers").select("id").eq("created_by", sourcerId).eq("name_key", sName.toLowerCase()).maybeSingle();
      let seller = existing as { id: string } | null; let sErr = null;
      if (!seller) { const ins = await db.from("external_sellers").insert({ created_by: sourcerId, name: sName, market_id: r.market_id, location: b.sellerLocation ?? null, phone: b.sellerPhone ?? null }).select("id").single(); seller = ins.data; sErr = ins.error; }
      if (sErr || !seller) throw new HttpError(500, "Could not record the seller.");
      const { data: rec, error: pErr } = await db.from("external_purchase_records").insert({ request_id: r.id, external_seller_id: seller.id, recorded_by: sourcerId, purchase_date: new Date().toISOString().slice(0, 10), amount_minor: amountMinor, currency: r.currency, payment_method: b.paymentMethod, receipt_number: b.receiptNumber ?? null, product: r.product_type, notes: b.notes ?? null }).select("id").single();
      if (pErr || !rec) throw new HttpError(409, "A purchase has already been recorded for this request.");
      if (evidence.length) await db.from("external_purchase_evidence").insert(evidence.map((e) => ({ record_id: rec.id, kind: ["receipt", "bank_transfer_proof", "pos_receipt", "cash_receipt", "invoice"].includes(e.kind) ? e.kind : "other", storage_path: e.storagePath ?? `${r.id}/missing`, caption: e.caption || null, mime: e.mime, size_bytes: e.sizeBytes, uploaded_by: sourcerId })));
      await transitionSourcing(db, r, "PURCHASED", sourcerId, undefined, { amountMinor }, { actual_goods_minor: amountMinor, purchased_at: new Date().toISOString() });
    }
    else if (action === "procurement_failed") {
      if (!b.reason?.trim()) throw new HttpError(400, "Tell the client why the goods couldn't be bought.");
      if (r.status !== "PROCUREMENT_FAILED") await transitionSourcing(db, r, "PROCUREMENT_FAILED", sourcerId, b.reason);
      const authorization = req.headers.get("Authorization");
      const url = Deno.env.get("SUPABASE_URL");
      const anon = Deno.env.get("SUPABASE_ANON_KEY");
      if (!authorization || !url || !anon) throw new HttpError(503, "EscrowPay sourcing refunds are not configured.");
      const response = await fetch(url + "/functions/v1/escrowpay-sourcing", {
        method: "POST",
        headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refund_all", requestId: r.id }),
      });
      const result = await response.json().catch(() => ({}));
      return new Response(JSON.stringify(result), { status: response.status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }
    else if (action === "arrange_delivery") { await transitionSourcing(db, r, "DELIVERY_PENDING", sourcerId); }
    else if (action === "in_transit") { await transitionSourcing(db, r, "IN_TRANSIT", sourcerId); }
    else if (action === "mark_delivered") {
      await transitionSourcing(db, r, "DELIVERED_PENDING_RECEIPT", sourcerId, undefined, {}, { delivered_at: new Date().toISOString() });
      await db.from("notifications").insert({ user_id: r.client_id, event_type: "order_status_change", title: "Confirm you received your goods", body: `${r.product_type}: check the goods, then confirm receipt in TES. Nothing is paid out until you do.` });
    }
    return jsonResponse({ ok: true, status: r.status });
  } catch (e) { return errorResponse(e); }
});
