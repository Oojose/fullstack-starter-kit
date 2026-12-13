import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!authorization || !url || !anon || !service) return json({ error: "Authenticated session required" }, 401);
  const auth = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const { data: authData, error: authError } = await auth.auth.getUser();
  if (authError || !authData.user) return json({ error: "Not authenticated" }, 401);
  const userId = authData.user.id;
  const db = createClient(url, service);

  try {
    const body = await req.json();
    const orderId = body?.orderId;
    const method = body?.method ?? "in_app";
    if (typeof orderId !== "string" || !["in_app", "otp", "signature"].includes(method)) return json({ error: "Valid orderId and receipt method are required" }, 400);
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
    if (!order) return json({ error: "Order not found" }, 404);
    if (order.buyer_id !== userId) return json({ error: "Only the buyer can confirm receipt" }, 403);
    if (order.status !== "DELIVERED_PENDING_REVIEW") return json({ error: "This order is not awaiting receipt confirmation" }, 409);
    const { data: payment } = await db.from("payments").select("id").eq("order_id", orderId)
      .eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace").maybeSingle();
    if (!payment) return json({ error: "Legacy wallet/Paystack settlement is retired. This order requires manual support review." }, 409);
    if (order.agent_id) {
      const { data: evidence } = await db.from("delivery_evidence").select("id").eq("order_id", orderId).maybeSingle();
      if (!evidence) return json({ error: "The transporter has not recorded handover evidence" }, 409);
    }

    const now = new Date();
    const alreadyConfirmed = Boolean(order.receipt_confirmed_at);
    let inspectionEnd = order.inspection_ends_at ? new Date(order.inspection_ends_at) : null;
    if (!alreadyConfirmed) {
      const { error: receiptError } = await db.from("delivery_receipt_confirmations").insert({
        order_id: orderId, buyer_id: userId, method,
        quantity_confirmed: body.quantityConfirmed ?? null,
        condition: body.condition ?? null,
        damaged_flag: body.damagedFlag === true || body.condition === "damaged",
        note: typeof body.note === "string" ? body.note.slice(0, 1000) : null,
      });
      if (receiptError) return json({ error: "Receipt was already confirmed or could not be recorded" }, 409);
      const inspectionActive = Boolean(order.inspection_buyer_agreed_at && order.inspection_seller_agreed_at);
      inspectionEnd = inspectionActive && Number(order.inspection_hours) > 0
        ? new Date(now.getTime() + Number(order.inspection_hours) * 3600000)
        : null;
      const { error: updateError } = await db.from("orders").update({
        receipt_confirmed_at: now.toISOString(), receipt_method: method,
        inspection_ends_at: inspectionEnd?.toISOString() ?? null,
      }).eq("id", orderId).eq("status", "DELIVERED_PENDING_REVIEW");
      if (updateError) return json({ error: "Receipt recorded but order update requires support review" }, 409);
      await db.from("audit_log").insert({ actor_user_id: userId, action: "BUYER_RECEIPT_CONFIRMED", entity_type: "order", entity_id: orderId, after_state: { method, inspection_ends_at: inspectionEnd?.toISOString() ?? null } });
      if (inspectionEnd && inspectionEnd.getTime() > now.getTime()) {
        await db.from("scheduled_jobs").upsert({ job_type: "inspection_release", run_at: inspectionEnd.toISOString(), payload: { orderId }, idempotency_key: "inspection_release:" + orderId }, { onConflict: "idempotency_key" });
        return json({ ok: true, receiptConfirmed: true, inspectionEndsAt: inspectionEnd.toISOString(), releasePending: true });
      }
    } else {
      if (order.marketplace_resolution_status === "open" || order.status === "DISPUTED") return json({ error: "A disputed order cannot be released" }, 409);
      if (inspectionEnd && inspectionEnd.getTime() > now.getTime()) {
        await db.from("orders").update({ inspection_released_early_at: now.toISOString() }).eq("id", orderId);
      }
    }

    const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
      method: "POST",
      headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "release", orderId, early: true }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return json({ ok: true, receiptConfirmed: true, releasePending: true, code: result.code ?? "provider_release_pending", message: "Receipt is saved. EscrowPay release remains locked until its payout destination is sandbox-verified." }, 202);
    }
    return json({ ok: true, receiptConfirmed: true, provider: result });
  } catch {
    return json({ error: "Receipt confirmation could not be completed" }, 500);
  }
});
