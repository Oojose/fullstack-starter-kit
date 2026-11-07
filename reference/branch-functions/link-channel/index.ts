import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/**
 * Starts a channel connection. Real WhatsApp/Telegram linking is a deep-link + verified
 * callback flow (§21, §28) — this creates the `pending` row and returns what the frontend
 * needs to send the person to the provider. Marking it `connected` happens from the provider's
 * callback/webhook, never from this call alone, so a browser can't fake a connection.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), userId, "link_channel", { limit: 10, windowMs: 3600000 }, "linking channels");   // abuse / cost control
    const { channel } = await req.json();
    if (!["whatsapp", "telegram"].includes(channel)) throw new HttpError(400, "channel must be whatsapp or telegram.");

    const enabledFlag = channel === "whatsapp" ? Deno.env.get("ENABLE_WHATSAPP") : Deno.env.get("ENABLE_TELEGRAM");
    if (enabledFlag !== "true") throw new HttpError(409, `${channel} isn't enabled on this deployment yet.`);

    const db = serviceClient();
    const { data, error } = await db.from("channel_connections")
      .upsert({ user_id: userId, channel, status: "pending" }, { onConflict: "user_id,channel" })
      .select().single();
    if (error) throw new HttpError(500, "Could not start the channel connection.");

    // Real deep link would encode a signed, short-lived challenge token here (§20's deep-link signer).
    const deepLink = channel === "telegram"
      ? `https://t.me/tes_bot?start=${data.id}`
      : `https://wa.me/${Deno.env.get("WHATSAPP_BUSINESS_NUMBER") ?? ""}?text=link_${data.id}`;

    return jsonResponse({ connectionId: data.id, deepLink, status: "pending" });
  } catch (e) { return errorResponse(e); }
});
