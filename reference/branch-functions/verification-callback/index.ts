import { serviceClient, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { hmacSha256Hex, constantTimeEqual } from "../_shared/webhookSignature.ts";

/**
 * Identity / business / screening provider -> TES. Deploy with --no-verify-jwt; trust comes from the HMAC over the RAW body.
 * Required secret: VERIFICATION_WEBHOOK_SECRET. Header: x-tes-signature (hex HMAC-SHA256).
 * This accepts a NEUTRAL envelope; each real provider needs a thin adapter that maps its own callback to this shape.
 * The adapter for a specific provider is NOT included: it must be written against that provider's documentation and tested with sandbox keys.
 *   { provider, event_id, case_id, check: "identity"|"business"|"aml"|"role_credential"|"payout", status: "passed"|"failed"|"needs_review"|"pending",
 *     provider_ref, summary: { ...outcome-only fields }, expires_at? }
 * Only an allowlist of outcome fields is stored. Raw ID numbers, BVN/NIN and biometric data are dropped here and refused by the database as well.
 */
const ALLOWED_SUMMARY_KEYS = ["match", "match_level", "reason", "reason_code", "hits", "score_band", "document_type", "country", "checked_at"];
const ALLOWED_CHECKS = ["identity", "business", "aml", "role_credential", "payout"];

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    const secret = Deno.env.get("VERIFICATION_WEBHOOK_SECRET");
    if (!secret) return new Response("Not configured", { status: 503 });
    const raw = await req.text();
    const header = (req.headers.get("x-tes-signature") ?? "").toLowerCase();
    const valid = header.length > 0 && constantTimeEqual(await hmacSha256Hex(secret, raw), header);
    const payloadHash = await hmacSha256Hex("payload-hash", raw);
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(raw); } catch { if (valid) throw new HttpError(400, "Bad payload."); }
    const db = serviceClient();
    const provider = String(body.provider ?? "unknown").slice(0, 40);
    const eventId = String(body.event_id ?? payloadHash).slice(0, 120);
    if (!valid) {                                     // recorded for visibility, never applied
      await db.rpc("verification_apply_provider_result", { p_provider: provider, p_event_id: `bad:${payloadHash}`, p_signature_valid: false, p_payload_hash: payloadHash, p_case: "00000000-0000-0000-0000-000000000000", p_check: "identity", p_status: "pending", p_provider_ref: null, p_summary: {}, p_expires: null });
      return new Response("Invalid signature", { status: 401 });
    }
    if (!ALLOWED_CHECKS.includes(String(body.check))) throw new HttpError(400, "Unknown check.");
    const summaryIn = (body.summary && typeof body.summary === "object" ? body.summary : {}) as Record<string, unknown>;
    const summary: Record<string, unknown> = {};
    for (const k of ALLOWED_SUMMARY_KEYS) if (k in summaryIn) summary[k] = summaryIn[k];
    const { data, error } = await db.rpc("verification_apply_provider_result", {
      p_provider: provider, p_event_id: eventId, p_signature_valid: true, p_payload_hash: payloadHash, p_case: String(body.case_id), p_check: String(body.check),
      p_status: String(body.status), p_provider_ref: body.provider_ref ? String(body.provider_ref).slice(0, 120) : null, p_summary: summary, p_expires: body.expires_at ? String(body.expires_at) : null,
    });
    if (error) { console.error("verification callback failed"); return new Response("Retry", { status: 500 }); }
    return jsonResponse({ ok: true, outcome: data });
  } catch (e) { return errorResponse(e); }
});
