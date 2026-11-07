import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { idempotent } from "../_shared/idempotency.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { validateCategoryAttributes, getCategorySchema } from "../_shared/categorySchemas.ts";
import { transitionSourcing, startSourcerMatching } from "../_shared/sourcingEngine.ts";
import { resolveRequestMarket } from "../_shared/sourcerMatching.ts";

/** Buyer, seller or agent requests a Sourcer. Requires enough AVAILABLE funds (reserved money elsewhere doesn't count); reserves the budget. */
Deno.serve(idempotent("create-sourcing-request", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const clientId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), clientId, "create_sourcing", { limit: 20, windowMs: 3600000 }, "creating sourcing requests");   // abuse / cost control
    const b = await req.json();
    const db = serviceClient();
    const { data: me } = await db.from("profiles").select("role").eq("id", clientId).single();
    if (!me || !["buyer", "seller", "agent"].includes(me.role)) throw new HttpError(403, "Only buyers, sellers and agents can request a Sourcer.");
    const { data: schemaRow } = await db.from("category_schemas").select("*").eq("id", b.category).maybeSingle();
    const schema = schemaRow ? { id: schemaRow.id, label: schemaRow.label, allowCustomAttributes: schemaRow.allow_custom_attributes, fields: schemaRow.fields } : getCategorySchema(b.category);
    const v = validateCategoryAttributes(schema, b.attributes ?? {}, b.customAttributes ?? []);
    if (!v.ok) throw new HttpError(400, Object.values(v.errors)[0]!);
    if (!b.productType?.trim() || !(b.quantity > 0) || !b.country || !b.currency) throw new HttpError(400, "Product, quantity, country and currency are required.");
    const budgetMinor = Math.round(Number(b.maxBudget ?? b.budget) * 100);
    if (!Number.isSafeInteger(budgetMinor) || budgetMinor <= 0) throw new HttpError(400, "Enter a budget so a Sourcer knows what you are prepared to spend.");

    const { data: bal } = await db.from("wallet_balances").select("available_minor").eq("user_id", clientId).eq("currency", b.currency).maybeSingle();
    if (Number(bal?.available_minor ?? 0) < budgetMinor) throw new HttpError(402, "You need enough available funds in your TES wallet to request a Sourcer. Top up first (money already reserved elsewhere doesn't count).");

    // §34: an explicit market wins; otherwise a geocoded location is matched to the nearest known market (within 30 km).
    const loc = b.location && Number.isFinite(b.location.lat) && Number.isFinite(b.location.lng) && Math.abs(b.location.lat) <= 90 && Math.abs(b.location.lng) <= 180 ? { lat: Number(b.location.lat), lng: Number(b.location.lng), text: String(b.location.text ?? "").slice(0, 200) } : null;
    let marketId: string | null = b.marketId ?? null, autoResolved = false;
    if (!marketId && loc) {
      const { data: mk } = await db.from("markets").select("id, name, country, state, lga, city, latitude, longitude").eq("is_active", true);
      const res = resolveRequestMarket({ point: loc }, (mk ?? []).map((m: { id: string; name: string; country: string; state: string; lga: string; city: string; latitude: number | null; longitude: number | null }) => ({ id: m.id, name: m.name, country: m.country, state: m.state, lga: m.lga, city: m.city, lat: m.latitude, lng: m.longitude })));
      if (res.market) { marketId = res.market.id; autoResolved = true; }
    }
    const { data: r, error } = await db.from("sourcing_requests").insert({
      location_text: loc?.text ?? null, location_lat: loc?.lat ?? null, location_lng: loc?.lng ?? null, market_auto_resolved: autoResolved,
      client_id: clientId, client_role: me.role, category: b.category, product_type: b.productType, description: b.description ?? b.productType, quantity: b.quantity, unit: b.unit ?? null,
      attributes: b.attributes ?? {}, custom_attributes: b.customAttributes ?? [], market_id: marketId, preferred_market_text: b.preferredMarket ?? null,
      country: b.country, state: b.state ?? null, lga: b.lga ?? null, city: b.city ?? null, budget_minor: Math.round(Number(b.budget ?? b.maxBudget) * 100), max_budget_minor: budgetMinor, currency: b.currency,
      required_by: b.requiredBy ?? null, delivery_destination: b.deliveryDestination ?? {}, verification_requirements: b.verificationRequirements ?? [], bargaining_mode: b.bargainingMode ?? "sourcer",
      instructions: b.instructions ?? null, notes: b.notes ?? null, preferred_sourcer_id: b.preferredSourcerId ?? null, communication_preference: b.communicationPreference ?? "in_app", reserved_minor: budgetMinor,
    }).select().single();
    if (error || !r) throw new HttpError(500, "Could not create the request.");
    await db.from("sourcing_items").insert({ request_id: r.id, description: b.description ?? b.productType, quantity: b.quantity, unit: b.unit ?? null, attributes: b.attributes ?? {} });
    const { error: resErr } = await db.rpc("ledger_post_transfer", { p_from: `user_available:${clientId}`, p_to: `user_reserved:${clientId}`, p_amount: budgetMinor, p_currency: b.currency, p_type: "wallet_reservation", p_key: `reserve:${r.id}`, p_sourcing: r.id });
    if (resErr) { await db.from("sourcing_requests").delete().eq("id", r.id); throw new HttpError(402, "Your available balance changed — top up and try again."); }
    await db.from("wallet_reservations").insert({ user_id: clientId, amount_minor: budgetMinor, currency: b.currency, purpose: "sourcing_request", sourcing_request_id: r.id });

    await transitionSourcing(db, r, "SUBMITTED", clientId);
    await transitionSourcing(db, r, "MATCHING", null);
    const queued = await startSourcerMatching(db, r);
    if (queued === 0) { await transitionSourcing(db, r, "REJECTED", null, "No eligible Sourcer serves this market and category yet."); await db.rpc("ledger_post_transfer", { p_from: `user_reserved:${clientId}`, p_to: `user_available:${clientId}`, p_amount: budgetMinor, p_currency: b.currency, p_type: "reservation_release", p_key: `release:${r.id}`, p_sourcing: r.id }); }
    else await transitionSourcing(db, r, "SOURCER_OFFERED", null);
    return jsonResponse({ ok: true, requestId: r.id, status: r.status, sourcersMatched: queued });
  } catch (e) { return errorResponse(e); }
}));
