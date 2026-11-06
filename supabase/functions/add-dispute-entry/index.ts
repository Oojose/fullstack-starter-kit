import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { disputeEntryProblem, type DisputeRole } from "../_shared/disputes.ts";
import { evidenceFileProblem } from "../_shared/collaboration.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { parseAdminRequirement } from "../_shared/mfa.ts";

/** A party adds a statement/evidence to an open dispute, or an admin asks one of them for more. Moves no money. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const { orderId, requestId, kind = "statement", body = "", evidence = [], askedOf = null } = await req.json();
    const db = serviceClient();
    const { data: me } = await db.from("profiles").select("display_name, is_platform_admin").eq("id", userId).single();
    // The subject is an order (buyer/seller/agent) or a sourcing request (client/sourcer).
    let status: string, parties: Record<string, string | null>, label: string, role: DisputeRole | null, hasThirdParty = false;
    if (requestId) {
      const { data: r } = await db.from("sourcing_requests").select("id, status, client_id, sourcer_id, product_type").eq("id", requestId).single();
      if (!r) throw new HttpError(404, "Request not found.");
      status = r.status; parties = { client: r.client_id, sourcer: r.sourcer_id }; label = r.product_type; hasThirdParty = false;
      role = me?.is_platform_admin ? "admin" : userId === r.client_id ? "client" : userId === r.sourcer_id ? "sourcer" : null;
    } else {
      const { data: order } = await db.from("orders").select("id, status, buyer_id, seller_id, agent_id, item_summary").eq("id", orderId).single();
      if (!order) throw new HttpError(404, "Order not found.");
      status = order.status; parties = { buyer: order.buyer_id, seller: order.seller_id, agent: order.agent_id }; label = order.item_summary; hasThirdParty = Boolean(order.agent_id);
      role = me?.is_platform_admin ? "admin" : userId === order.buyer_id ? "buyer" : userId === order.seller_id ? "seller" : userId === order.agent_id ? "agent" : null;
    }
    if (!role) throw new HttpError(404, "Not found.");
    if (role === "admin") await requireMfa(req, db, userId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
    if (kind === "info_request" && !(askedOf && parties[askedOf])) throw new HttpError(400, "That person isn't part of this dispute.");
    for (const e of evidence) { if (e.mime) { const fp = evidenceFileProblem({ name: e.fileName ?? "", mime: e.mime, sizeBytes: e.sizeBytes ?? 0 }); if (fp) throw new HttpError(400, fp); } }
    const problem = disputeEntryProblem({ status, role, kind, body, evidence, askedOf }, hasThirdParty); if (problem) throw new HttpError(400, problem);
    await enforceRateLimit(db, userId, "dispute_entry", { limit: 20, windowMs: 3_600_000 }, "updating the dispute");
    const { error } = await db.from("dispute_entries").insert({ order_id: requestId ? null : orderId, sourcing_request_id: requestId ?? null, author_id: userId, author_role: role, kind, body: String(body).trim(), evidence, asked_of: kind === "info_request" ? askedOf : null });
    if (error) throw new HttpError(500, "That couldn't be saved. Try again.");
    const targets = kind === "info_request" ? [parties[askedOf as string]] : Object.values(parties).filter((x) => x && x !== userId);
    for (const t of targets) if (t) await db.from("notifications").insert({ user_id: t, event_type: "dispute_opened", title: kind === "info_request" ? "TES needs more information" : "New evidence on a dispute", body: `${label}: ${kind === "info_request" ? String(body).trim() : "open it to read the new evidence."}`, related_order_id: requestId ? null : orderId });
    await db.from("audit_log").insert({ actor_user_id: userId, action: kind === "info_request" ? "DISPUTE_INFO_REQUESTED" : "DISPUTE_EVIDENCE_ADDED", entity_type: requestId ? "sourcing_request" : "order", entity_id: requestId ?? orderId, after_state: { summary: `${role}: ${kind === "info_request" ? `asked ${askedOf} for more` : `added ${evidence.length} file(s)`}` } });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
