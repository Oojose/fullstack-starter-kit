import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const { channel } = await req.json();
    const db = serviceClient();
    const { error } = await db.from("channel_connections")
      .update({ status: "disconnected", disconnected_at: new Date().toISOString() })
      .eq("user_id", userId).eq("channel", channel);
    if (error) throw new HttpError(500, "Could not disconnect the channel.");
    await db.from("audit_log").insert({ actor_user_id: userId, action: "CHANNEL_DISCONNECTED", entity_type: "channel_connection", metadata: { channel } });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
