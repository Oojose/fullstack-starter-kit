import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

const NEXT: Record<string, string> = {
  prospecting: "negotiating", negotiating: "order_placed", order_placed: "in_progress", in_progress: "completed",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const agentId = await getCallerId(req);
    const { dealId, toStatus } = await req.json();
    const db = serviceClient();
    const { data: deal } = await db.from("deals").select("*").eq("id", dealId).single();
    if (!deal) throw new HttpError(404, "Deal not found.");
    if (deal.agent_id !== agentId) throw new HttpError(403, "You don't have permission to update this deal.");

    const expected = toStatus ?? NEXT[deal.status];
    if (!expected || (NEXT[deal.status] && expected !== NEXT[deal.status])) {
      throw new HttpError(409, `Cannot move this deal from ${deal.status} to ${expected}.`);
    }

    const commissionAmount = expected === "completed" ? Number(deal.estimated_value) * (Number(deal.commission_pct) / 100) : deal.commission_amount;
    await db.from("deals").update({
      status: expected, commission_amount: commissionAmount,
      completed_at: expected === "completed" ? new Date().toISOString() : deal.completed_at,
    }).eq("id", dealId);

    await db.from("deal_events").insert({ deal_id: dealId, actor_user_id: agentId, event_type: "DEAL_UPDATED", metadata: { from: deal.status, to: expected } });
    await db.from("audit_log").insert({ actor_user_id: agentId, action: "DEAL_UPDATED", entity_type: "deal", entity_id: dealId, before_state: { status: deal.status }, after_state: { status: expected } });
    if (expected === "completed") {
      await db.from("notifications").insert({ user_id: agentId, event_type: "deal_update", title: "Deal completed", body: `Commission recorded: ${commissionAmount} ${deal.currency}` });
    }

    return jsonResponse({ ok: true, status: expected, commissionAmount });
  } catch (e) { return errorResponse(e); }
});
