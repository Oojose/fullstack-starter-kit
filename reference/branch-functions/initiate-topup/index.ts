import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { idempotent } from "../_shared/idempotency.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { providerConfig, initializeCheckout, validateTopUpAmount } from "../_shared/paymentProvider.ts";

/** Start a wallet top-up. Creates a pending intent and returns the provider's checkout URL. NOTHING is credited here —
 *  the wallet only changes when the provider's signed webhook arrives and is verified (see payment-webhook). */
Deno.serve(idempotent("initiate-topup", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), userId, "topup", { limit: 10, windowMs: 3600000 }, "starting top-ups");   // abuse / cost control
    // Launch scope is NGN bank transfer into a dedicated virtual account (create-virtual-account). Card checkout stays OFF unless explicitly enabled.
    if (Deno.env.get("CARD_TOPUPS_ENABLED") !== "true") return jsonResponse({ error: "Card top-ups aren't available. Add money by bank transfer to your personal account number.", code: "card_topups_disabled" }, 403);
    const { amountMinor, currency = "NGN", callbackUrl } = await req.json();
    const cfg = providerConfig();
    if (!cfg) return jsonResponse({ error: "Wallet top-ups aren't available yet.", code: "provider_not_configured" }, 503);   // never pretend
    const bad = validateTopUpAmount(Number(amountMinor), Number(Deno.env.get("TOPUP_MIN_MINOR") ?? 10_000), Number(Deno.env.get("TOPUP_MAX_MINOR") ?? 500_000_000));
    if (bad) throw new HttpError(400, bad);
    if (currency !== "NGN") throw new HttpError(400, "Only NGN top-ups are supported right now.");

    const db = serviceClient();
    const { data: u } = await db.auth.admin.getUserById(userId);
    if (!u?.user?.email) throw new HttpError(409, "Your account needs an email address before you can top up.");
    const reference = `tes_topup_${crypto.randomUUID().replaceAll("-", "")}`;
    const { error } = await db.from("topup_intents").insert({ user_id: userId, reference, amount_minor: Number(amountMinor), currency });
    if (error) throw new HttpError(500, "Could not start the top-up. Try again.");
    try {
      const { authorizationUrl } = await initializeCheckout(cfg, { email: u.user.email, amountMinor: Number(amountMinor), currency, reference, callbackUrl });
      return jsonResponse({ ok: true, reference, authorizationUrl });
    } catch (e) {
      await db.from("topup_intents").update({ status: "failed" }).eq("reference", reference);
      console.error("topup initialize failed");                                   // no secrets / payloads in logs
      throw new HttpError(502, "The payment provider couldn't start the checkout. Try again shortly.");
    }
  } catch (e) { return errorResponse(e); }
}));
