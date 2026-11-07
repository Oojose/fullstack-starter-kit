import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing } from "../_shared/sourcingEngine.ts";
import { allocateSourcingDispute } from "../_shared/sourcingSettlement.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { parseAdminRequirement } from "../_shared/mfa.ts";
import { issueSourcingRefundReceipts } from "../_shared/receipts.ts";

/** Platform admin resolves a DISPUTED sourcing request: chooses the % of the escrow the Sourcer receives; the rest returns to the client.
 *  Money moves in ONE atomic ledger call BEFORE the status changes; a written note is required and goes to the audit log. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const adminId = await getCallerId(req);
    const { requestId, sourcerPercent, note } = await req.json();
    if (!note?.trim()) throw new HttpError(400, "A resolution note is required.");
    const db = serviceClient();
    const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", adminId).single();
    if (!admin?.is_platform_admin) throw new HttpError(403, "Only platform admins can resolve disputes.");
    await requireMfa(req, db, adminId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
    const { data: r } = await db.from("sourcing_requests").select("*").eq("id", requestId).single();
    if (!r) throw new HttpError(404, "Request not found.");
    if (r.status !== "DISPUTED") throw new HttpError(409, `This request is ${r.status} — there is no open dispute to resolve.`);
    let a; try { a = allocateSourcingDispute({ escrowMinor: Number(r.escrow_minor), sourcerPercent: Number(sourcerPercent) }); } catch (e) { throw new HttpError(400, (e as Error).message); }
    const lines = [
      ...(a.sourcerMinor > 0 ? [{ from: `escrow:${r.id}`, to: `user_available:${r.sourcer_id}`, amount: a.sourcerMinor, currency: r.currency, type: "sourcer_service_fee", key: `sourcing-dispute:${r.id}:sourcer`, sourcing: r.id }] : []),
      ...(a.clientMinor > 0 ? [{ from: `escrow:${r.id}`, to: `user_available:${r.client_id}`, amount: a.clientMinor, currency: r.currency, type: "refund", key: `sourcing-dispute:${r.id}:client`, sourcing: r.id }] : []),
    ];
    const { error } = await db.rpc("ledger_post_batch", { p_transfers: lines });
    if (error) throw new HttpError(409, "The resolution could not be posted; nothing changed. Try again.");
    await transitionSourcing(db, r, "RESOLVED", adminId, note);
    await transitionSourcing(db, r, Number(sourcerPercent) === 0 ? "REFUNDED" : "CLOSED", null);
    await issueSourcingRefundReceipts(db, r, Number(r.escrow_minor), a.sourcerMinor, a.clientMinor);
    await db.from("audit_log").insert({ actor_user_id: adminId, action: "SOURCING_DISPUTE_RESOLVED", entity_type: "sourcing_request", entity_id: r.id, after_state: { sourcerPercent, note, allocation: a } });
    await db.from("notifications").insert([r.client_id, r.sourcer_id].map((uid) => ({ user_id: uid, event_type: "dispute_opened", title: "Dispute resolved", body: `${r.product_type}: ${note}` })));
    return jsonResponse({ ok: true, allocation: a });
  } catch (e) { return errorResponse(e); }
});
