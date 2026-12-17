import { getCallerId, HttpError, serviceClient } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let adminId: string;
  try {
    adminId = await getCallerId(req);
  } catch {
    return json({ error: "Not authenticated" }, 401);
  }

  const authorization = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!authorization || !url || !anon || !service) {
    return json({ error: "Server configuration is unavailable" }, 503);
  }
  const db = serviceClient();

  try {
    await requireMfa(req, db, adminId, "always");
    const { orderId, sellerPercent, note } = await req.json();
    if (typeof orderId !== "string" || ![0,100].includes(sellerPercent) || typeof note !== "string" || !note.trim()) return json({ error: "A valid order, full-refund or full-release outcome, and written note are required" }, 400);
    const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", adminId).maybeSingle();
    if (!admin?.is_platform_admin) return json({ error: "Only platform administrators can resolve disputes" }, 403);

    const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
    if (!order) return json({ error: "Order not found" }, 404);
    if (order.status !== "DISPUTED") return json({ error: "There is no open dispute for this order" }, 409);
    const { data: payment } = await db.from("payments").select("id,payment_model,provider_name").eq("order_id", orderId).maybeSingle();
    if (payment?.payment_model === "paystack_marketplace_split" || payment?.provider_name === "paystack") {
      return json({ error: "Paystack is retired. Historical Paystack disputes require manual provider reconciliation and cannot be settled through TES ledger." }, 409);
    }
    if (payment?.payment_model !== "escrowpay_marketplace" || payment?.provider_name !== "escrowpay") {
      return json({ error: "Legacy internal-wallet dispute settlement is retired. This case requires manual support and ledger review." }, 409);
    }
    if (sellerPercent === 0) {
      const { data: existing } = await db.from("marketplace_refund_requests").select("id").eq("order_id", orderId).eq("payment_id", payment.id).eq("status", "approved_for_provider_refund").limit(1).maybeSingle();
      if (!existing) {
        const { error } = await db.from("marketplace_refund_requests").insert({
          order_id: orderId, payment_id: payment.id, requested_by: order.buyer_id, reason: note.trim().slice(0,2000),
          evidence: [], status: "approved_for_provider_refund", reviewed_by: adminId, review_note: note.trim().slice(0,2000),
          requested_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        });
        if (error) return json({ error: "Could not record the approved refund decision" }, 409);
      }
      await db.from("orders").update({ marketplace_resolution_status: "approved_for_provider_refund" }).eq("id", orderId).eq("status", "DISPUTED");
    } else {
      await db.from("orders").update({ marketplace_resolution_status: "closed_no_refund" }).eq("id", orderId).eq("status", "DISPUTED");
    }
    const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
      method: "POST", headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ action: sellerPercent === 0 ? "refund" : "admin_release", orderId }),
    });
    const result = await response.json().catch(() => ({}));
    await db.from("audit_log").insert({ actor_user_id: adminId, action: "ESCROWPAY_DISPUTE_RESOLUTION_REQUESTED", entity_type: "order", entity_id: orderId, after_state: { sellerPercent, note: note.trim().slice(0,2000), provider_response: { status: response.status, code: result.code ?? null } } });
    if (!response.ok) return json({ ok: false, decisionRecorded: true, providerOperationPending: true, code: result.code ?? "provider_operation_pending", error: result.error ?? "Provider operation is not yet verified or confirmed" }, 202);
    return json({ ok: true, finalStatus: sellerPercent === 0 ? "REFUNDED" : "SETTLED", provider: result });
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message, code: error.code }, error.status);
    }
    return json({ error: "Dispute resolution could not be completed" }, 500);
  }
});
