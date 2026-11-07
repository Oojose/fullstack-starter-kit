import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { cleanFreeText } from "../_shared/catalog.ts";
import { normalizePhone, whatsappInviteLink } from "../_shared/phone.ts";

/**
 * A seller or Sourcer adds a transporter they know. If that phone number already belongs to a transporter on TES, that person is added to the caller's list.
 * Otherwise TES generates an account for them (a real account, created from a name and phone number) so they have a presence in the app, can be assigned to orders,
 * and can be paid. They can claim the account later by signing in with that phone number. Until then it cannot withdraw (see request-withdrawal).
 * NOTE: Phone sign-in must be enabled in Supabase Auth for people to claim accounts; everything else works without it.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const db = serviceClient();
    await enforceRateLimit(db, callerId, "add_transporter", { limit: 10, windowMs: 3_600_000 }, "adding transporters");
    const { data: me } = await db.from("profiles").select("role, display_name").eq("id", callerId).single();
    if (!me || !["seller", "sourcer"].includes(me.role)) throw new HttpError(403, "Switch to your seller or Sourcer role to add a transporter.");

    const b = await req.json();
    const name = cleanFreeText(b.name, 80);
    const phone = normalizePhone(b.phone);
    if (name.length < 2) throw new HttpError(400, "Enter the transporter's name.");
    if (!phone) throw new HttpError(400, "Enter a valid phone number, for example 0803 123 4567.");

    // Already on TES? (an agent account with this number)
    const { data: foundId } = await db.rpc("_find_agent_by_phone", { p_phone: phone });
    let agentId: string | null = (foundId as string | null) ?? null;
    let created = false;
    if (agentId === callerId) throw new HttpError(400, "That's your own number.");

    if (!agentId) {
      const { data: made, error } = await db.auth.admin.createUser({ phone, phone_confirm: true, user_metadata: { role: "agent", display_name: name, managed: true } });
      if (error || !made?.user) throw new HttpError(409, "We couldn't create an account for that number. If they already use TES with a different number, ask them to share their TES number.");
      agentId = made.user.id; created = true;
      await db.from("profiles").update({ phone }).eq("id", agentId);
      const { error: apErr } = await db.from("agent_profiles").insert({
        user_id: agentId, display_name: name, managed: true, created_by: callerId, phone,
        // a generated account is only ever a delivery transporter until the person claims it
        capabilities: ["delivery"],
      });
      if (apErr) { await db.auth.admin.deleteUser(agentId).catch(() => {}); throw new HttpError(500, "Couldn't set up the transporter. Nothing was saved."); }
    }
    const { data: ap } = await db.from("agent_profiles").select("managed, claimed_at, display_name").eq("user_id", agentId).single();
    await db.from("known_transporters").upsert({ owner_id: callerId, agent_id: agentId, nickname: cleanFreeText(b.nickname, 60) || null }, { onConflict: "owner_id,agent_id" });
    await db.from("audit_log").insert({ actor_user_id: callerId, action: created ? "TRANSPORTER_ACCOUNT_GENERATED" : "TRANSPORTER_ADDED", entity_type: "profile", entity_id: agentId, after_state: { managed: ap?.managed ?? false } });

    const onApp = !ap?.managed || Boolean(ap?.claimed_at);
    const invite = whatsappInviteLink(phone, `Hi ${name.split(" ")[0]}, ${me.display_name} added you as a transporter on TES. Sign in with this phone number at tes.app to see your deliveries and get paid.`);
    return jsonResponse({ ok: true, agentId, name: ap?.display_name ?? name, onApp, created, inviteLink: onApp ? null : invite });
  } catch (e) { return errorResponse(e); }
});
