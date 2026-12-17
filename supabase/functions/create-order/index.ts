import { createClient } from "npm:@supabase/supabase-js@2.45.0";

const corsHeaders = () => {
  const origin = Deno.env.get("ALLOWED_ORIGIN")?.trim();
  return {
    "Access-Control-Allow-Origin": origin && origin !== "*" ? origin : "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    ...(origin && origin !== "*" ? { Vary: "Origin" } : {}),
  };
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const fail = (message: string, status: number) => json({ error: message }, status);
// eslint-disable-next-line no-control-regex
const cleanText = (v: unknown, max = 200) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders() });
  if (req.method !== "POST") return fail("Method not allowed.", 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return fail("Order service is not configured.", 503);
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return fail("Authentication required.", 401);
  // getCallerId-equivalent guard: auth.getUser validates the signed-in Supabase bearer JWT before service-role access.
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return fail("Your session is invalid or has expired.", 401);
  const db = createClient(url, service);
  const idemKey = req.headers.get("Idempotency-Key") ?? "";
  if (idemKey.length < 8 || idemKey.length > 128) return fail("A valid idempotency key is required.", 400);
  let body: Record<string, unknown>;
  let rawBody = "";
  try { rawBody = await req.text(); body = JSON.parse(rawBody); } catch { return fail("Invalid request body.", 400); }
  const requestHash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawBody)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { sellerId, quantity, unitPrice, currency = "NGN", deliveryDeadline, acceptedMarketplaceTerms, fulfillmentType } = body;
  const itemSummary = cleanText(body.itemSummary, 200);
  const qty = Number(quantity);
  const price = Number(unitPrice);
  if (acceptedMarketplaceTerms !== true) return fail("Buyer marketplace terms must be accepted before an order is submitted.", 400);
  if (fulfillmentType !== "pickup" && fulfillmentType !== "seller_delivery") return fail("Choose pickup or seller delivery.", 400);
  if (typeof sellerId !== "string" || !sellerId || sellerId === user.id || itemSummary.length < 2 ||
      !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0 ||
      !Number.isSafeInteger(Math.round(price * 100))) {
    return fail("Enter a seller, item description, quantity and valid unit price.", 400);
  }
  if (currency !== "NGN") return fail("Marketplace orders currently support NGN only.", 400);
  if (deliveryDeadline && (typeof deliveryDeadline !== "string" || Number.isNaN(Date.parse(deliveryDeadline)))) return fail("Choose a valid delivery deadline.", 400);

  const { data: existing } = await db.from("idempotency_keys").select("user_id,response").eq("scope", "create-order").eq("key", idemKey).maybeSingle();
  if (existing) {
    if (existing.user_id !== user.id) return fail("This request key belongs to another account.", 409);
    const saved = existing.response as { requestHash?: string; body?: unknown } | string | null;
    if (saved && typeof saved === "object" && "requestHash" in saved) {
      if (saved.requestHash !== requestHash) return fail("This request key was already used for a different order.", 422);
      if (saved.body) return json(saved.body);
    } else if (typeof saved === "string" && saved) {
      try { return json(JSON.parse(saved)); } catch { return fail("This order request is being reconciled. Please contact support before retrying.", 409); }
    }
    return fail("This order request is already being processed. Check your orders before retrying.", 409);
  }

  let createdOrderId: string | null = null;
  try {
    const { data: limited, error: limitError } = await db.rpc("rate_limit_hit", { p_user: user.id, p_bucket: "create_order", p_limit: 30, p_window_seconds: 3600 });
    if (limitError) throw new Error("rate limit service unavailable");
    if (Number(limited) > 0) return fail("Too many order requests. Please try again later.", 429);
    const { data: profile } = await db.from("profiles").select("role,display_name").eq("id", user.id).single();
    if (profile?.role !== "buyer") return fail("Only a buyer can place an order. Switch to your buyer role from the account menu.", 403);
    const { data: seller } = await db.from("seller_profiles").select("user_id,business_name").eq("user_id", sellerId).single();
    if (!seller) return fail("Seller not found.", 404);
    const requestedCategory = typeof body.category === "string" ? body.category : "other";
    const { data: category } = await db.from("category_schemas").select("id").eq("id", requestedCategory).eq("is_active", true).maybeSingle();
    const categoryId = category?.id ?? "other";
    const { data: commission } = await db.from("platform_commission_configs").select("commission_pct").eq("is_active", true).single();
    const commissionPct = commission ? Number(commission.commission_pct) : 3.55;
    if (!Number.isFinite(commissionPct) || commissionPct < 0 || commissionPct > 100) throw new Error("invalid commission configuration");

    const { error: idemError } = await db.from("idempotency_keys").insert({ scope: "create-order", key: idemKey, user_id: user.id, response: null });
    if (idemError) {
      if (idemError.code === "23505") return fail("This order request is already being processed. Check your orders before retrying.", 409);
      throw new Error("idempotency claim failed");
    }
    const total = Math.round(qty * price * 100) / 100;
    const { data: order, error: orderError } = await db.from("orders").insert({
      buyer_id: user.id, seller_id: sellerId, status: "SUBMITTED", currency: "NGN",
      subtotal: total, total, delivery_deadline: typeof deliveryDeadline === "string" && deliveryDeadline ? deliveryDeadline : null,
      item_summary: itemSummary, category: categoryId, fulfillment_type: fulfillmentType,
      platform_commission_pct: commissionPct,
      buyer_purchase_terms_version: "TES-MARKETPLACE-2026-12-v1",
      buyer_purchase_terms_accepted_at: new Date().toISOString(),
    }).select().single();
    if (orderError || !order) throw new Error("order insert failed");
    createdOrderId = order.id;
    const { error: itemError } = await db.from("order_items").insert({ order_id: order.id, description: itemSummary, quantity: qty, unit_price: price, currency: "NGN" });
    if (itemError) throw new Error("order item insert failed");
    const eventRows = await Promise.all([
      db.from("order_events").insert({ order_id: order.id, actor_user_id: user.id, event_type: "ORDER_CREATED", from_status: null, to_status: "SUBMITTED" }),
      db.from("audit_log").insert({ actor_user_id: user.id, action: "ORDER_CREATED", entity_type: "order", entity_id: order.id, before_state: { status: null }, after_state: { status: "SUBMITTED" } }),
      db.from("notifications").insert({ user_id: sellerId, event_type: "order_created", title: "New order request", body: itemSummary + " from a buyer — review in TES.", related_order_id: order.id }),
    ]);
    if (eventRows.some(x => x.error)) throw new Error("order audit or notification insert failed");
    const result = { order: { ...order, buyer_name: profile.display_name ?? "", seller_name: seller.business_name } };
    const { error: saveError } = await db.from("idempotency_keys").update({ response: { requestHash, body: result } }).eq("scope", "create-order").eq("key", idemKey).eq("user_id", user.id);
    if (saveError) throw new Error("idempotency response save failed");
    return json(result);
  } catch (error) {
    if (!createdOrderId) await db.from("idempotency_keys").delete().eq("scope", "create-order").eq("key", idemKey).eq("user_id", user.id);
    console.error("create-order failed", error instanceof Error ? error.message : "unknown error");
    return fail("Could not create the order. Check your orders before retrying.", 500);
  }
});