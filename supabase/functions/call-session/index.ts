import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { callConfig, checkProvider, roomNameFor, roomBody, tokenBody, createRoom, createToken, deleteRoom, joinUrl, startCallProblem, joinProblem, callRecord, ROOM_LIFETIME_SECONDS } from "../_shared/callProvider.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";

/** Actions: start (a participant rings the others), join (mint a short-lived token), end (record outcome + duration). Not recorded; private rooms. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const { action, orderId, dealId, kind = "audio", sessionId } = await req.json();
    const cfg = callConfig();
    if (action === "status") return jsonResponse({ ok: true, provider: "Daily", configured: cfg ? await checkProvider(cfg) : false });
    if (!cfg && action !== "end") return jsonResponse({ ok: false, code: "provider_not_connected", error: "In-app calling is not connected yet. Configure the Daily credentials in Supabase Edge Function secrets." }, 409);
    const db = serviceClient();
    const { data: me } = await db.from("profiles").select("display_name").eq("id", userId).single();
    const nowSeconds = Math.floor(Date.now() / 1000);

    if (action === "start") {
      if (!["audio", "video"].includes(kind)) throw new HttpError(400, "kind must be audio or video.");
      if (!orderId === !dealId) throw new HttpError(400, "Give either orderId or dealId.");
      await enforceRateLimit(db, userId, "call_start", { limit: 10, windowMs: 3_600_000 }, "starting calls");
      const subject = orderId
        ? (await db.from("orders").select("buyer_id, seller_id, agent_id, status, item_summary").eq("id", orderId).maybeSingle()).data
        : (await db.from("deals").select("buyer_id, seller_id, agent_id, status").eq("id", dealId).maybeSingle()).data;
      if (!subject) throw new HttpError(404, "Not found.");
      const ps = [subject.buyer_id, subject.seller_id, subject.agent_id].filter(Boolean) as string[];
      const problem = startCallProblem({ userId, participants: ps, subjectStatus: subject.status }); if (problem) throw new HttpError(403, problem);
      const id = crypto.randomUUID(), room = roomNameFor(id), exp = nowSeconds + ROOM_LIFETIME_SECONDS;
      const r = await createRoom(cfg, roomBody({ name: room, kind, nowSeconds }));
      if (!r.ok) throw new HttpError(502, r.message);
      const t = await createToken(cfg, tokenBody({ room, userName: me?.display_name ?? "TES member", kind, nowSeconds, roomExp: exp }));
      if (!t.ok) { await deleteRoom(cfg, room); throw new HttpError(502, t.message); }

      const { error } = await db.from("call_sessions").insert({ id, order_id: orderId ?? null, deal_id: dealId ?? null, started_by: userId, kind, room_name: room, participants: ps, expires_at: new Date(exp * 1000).toISOString() });
      if (error) { await deleteRoom(cfg, room); throw new HttpError(500, "The call couldn't be started."); }

      const notifications = ps.filter((p) => p !== userId).map((p) => ({
        user_id: p,
        event_type: "order_status_change",
        title: `Incoming ${kind} call`,
        body: `${me?.display_name ?? "Someone"} is calling you in TES. Open the order to join.`,
        related_order_id: orderId ?? null,
        related_deal_id: dealId ?? null,
      }));
      if (notifications.length) {
        const { error: notificationError } = await db.from("notifications").insert(notifications);
        if (notificationError) {
          await db.from("call_sessions").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", id);
          await deleteRoom(cfg, room);
          throw new HttpError(500, "The call couldn't notify the other participants. Please try again.");
        }
      }
      return jsonResponse({ ok: true, sessionId: id, url: joinUrl(cfg, room, String(t.data.token)) });
    }

    const { data: s } = await db.from("call_sessions").select("*").eq("id", sessionId).maybeSingle();
    if (!s || !(s.participants as string[]).includes(userId)) throw new HttpError(404, "Call not found.");

    if (action === "join") {
      const problem = joinProblem({ status: s.status, expiresAt: s.expires_at, participants: s.participants }, userId, new Date()); if (problem) throw new HttpError(409, problem);
      const exp = Math.floor(new Date(s.expires_at).getTime() / 1000);
      const t = await createToken(cfg, tokenBody({ room: s.room_name, userName: me?.display_name ?? "TES member", kind: s.kind, nowSeconds, roomExp: exp })); if (!t.ok) throw new HttpError(502, t.message);
      if (userId !== s.started_by && !s.answered_at) await db.from("call_sessions").update({ status: "active", answered_at: new Date().toISOString() }).eq("id", s.id).is("answered_at", null);
      return jsonResponse({ ok: true, url: joinUrl(cfg, s.room_name, String(t.data.token)) });
    }

    if (action === "end") {
      if (s.status === "ended") return jsonResponse({ ok: true, already: true });
      const ended = new Date();
      const { data: closed } = await db.from("call_sessions").update({ status: "ended", ended_at: ended.toISOString() }).eq("id", s.id).neq("status", "ended").select("id, answered_at, started_at").maybeSingle();
      if (!closed) return jsonResponse({ ok: true, already: true });          // another participant ended it first: record once
      if (cfg) await deleteRoom(cfg, s.room_name);
      const rec = callRecord({ answeredAt: closed.answered_at, startedAt: closed.started_at }, ended);
      const counterparty = (s.participants as string[]).find((p) => p !== s.started_by) ?? s.started_by;
      await db.from("calls").insert({ order_id: s.order_id, deal_id: s.deal_id, initiated_by: s.started_by, counterparty_id: counterparty, channel: "tes_voice", outcome: rec.outcome, duration_seconds: rec.durationSeconds, logged_by: userId, note: `In-app ${s.kind} call` });
      return jsonResponse({ ok: true, ...rec });
    }
    throw new HttpError(400, "Unknown action.");
  } catch (e) { return errorResponse(e); }
});
