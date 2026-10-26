import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing } from "../_shared/sourcingEngine.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { verificationSubmitProblem, ackProblem, ackEffect, evidenceFileProblem, RATE_LIMITS, type EvidenceItem } from "../_shared/collaboration.ts";

/**
 * Verification session (spec §25). action = "submit" (the SOURCER shows the goods) | "answer" (the CLIENT decides what happens next).
 * Nothing is paid and no price is agreed here. Evidence files were uploaded by the browser to the private `sourcing-evidence`
 * bucket first; this function checks the metadata and that every path belongs to this request.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const uid = await getCallerId(req);
    const b = await req.json();
    const db = serviceClient();

    if (b.action === "submit") {
      const { data: r } = await db.from("sourcing_requests").select("*").eq("id", b.requestId).single();
      if (!r) throw new HttpError(404, "Request not found.");
      if (r.sourcer_id !== uid) throw new HttpError(403, "Only the Sourcer on this request can submit a verification.");
      await enforceRateLimit(db, uid, "verification", RATE_LIMITS.verification, "sending verifications");
      const evidence = (b.evidence ?? []) as EvidenceItem[];
      for (const e of evidence) {
        if (e.storagePath && !e.storagePath.startsWith(`${r.id}/`)) throw new HttpError(400, "An attached file doesn't belong to this request.");
        if (e.mime) { const fp = evidenceFileProblem({ name: e.fileName ?? "", mime: e.mime, sizeBytes: e.sizeBytes ?? 0 }); if (fp) throw new HttpError(400, fp); }
      }
      const problem = verificationSubmitProblem({ status: r.status, targetItem: b.targetItem, evidence, notes: b.notes ?? "", outcome: b.outcome });
      if (problem) throw new HttpError(409, problem);
      if (r.status !== "VERIFYING") await transitionSourcing(db, r, "VERIFYING", uid);
      const { data: v, error } = await db.from("sourcing_verifications").insert({ request_id: r.id, sourcer_id: uid, client_id: r.client_id, target_item: String(b.targetItem).trim(), evidence, notes: b.notes ?? null, outcome: b.outcome }).select("id").single();
      if (error) throw new HttpError(409, "Wait for the client to answer your last verification before sending another.");
      await db.from("notifications").insert({ user_id: r.client_id, event_type: "order_status_change", title: b.outcome === "verified_by_sourcer" ? "Your Sourcer found the goods" : "Update from your Sourcer", body: `${r.product_type}: ${b.outcome === "verified_by_sourcer" ? "check the photos and tell them if it's right." : b.notes}` });
      return jsonResponse({ ok: true, verificationId: v.id });
    }

    if (b.action === "answer") {
      const { data: v } = await db.from("sourcing_verifications").select("*").eq("id", b.verificationId).single();
      if (!v) throw new HttpError(404, "Verification not found.");
      if (v.client_id !== uid) throw new HttpError(403, "Only the client can answer a verification.");
      const problem = ackProblem(b.ack, b.note, v.outcome, v.client_ack !== "pending"); if (problem) throw new HttpError(409, problem);
      const { data: r } = await db.from("sourcing_requests").select("*").eq("id", v.request_id).single();
      const eff = ackEffect(b.ack);
      const { error } = await db.from("sourcing_verifications").update({ client_ack: b.ack, client_note: b.note?.trim() || null, acknowledged_at: new Date().toISOString() }).eq("id", v.id).eq("client_ack", "pending");
      if (error) throw new HttpError(409, "You've already answered this verification.");
      if (eff.next === "NEGOTIATING" && r.status === "VERIFYING") await transitionSourcing(db, r, "NEGOTIATING", uid, b.note);
      await db.from("notifications").insert({ user_id: r.sourcer_id, event_type: "order_status_change", title: "The client answered your verification", body: `${r.product_type}: ${b.ack.replace("_", " ")}${b.note ? ` — ${b.note}` : ""}` });
      return jsonResponse({ ok: true, status: r.status });
    }
    throw new HttpError(400, 'action must be "submit" or "answer".');
  } catch (e) { return errorResponse(e); }
});
