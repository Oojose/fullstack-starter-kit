import { serviceClient, authedClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/** A verification reviewer asks to view ONE document. We check the staff role, refuse own documents, log the access, and return a link that lives 60 seconds. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), callerId, "verification_doc", { limit: 60, windowMs: 3600000 }, "opening documents");   // abuse / cost control
    const { documentId } = await req.json();
    const { data: roles } = await authedClient(req).rpc("my_staff_roles");
    if (!Array.isArray(roles) || !roles.includes("verification_reviewer")) throw new HttpError(403, "Only a verification reviewer can open documents.");
    const db = serviceClient();
    const { data: doc } = await db.from("verification_documents").select("id, user_id, case_id, storage_path, doc_type").eq("id", documentId).maybeSingle();
    if (!doc) throw new HttpError(404, "Document not found.");
    if (doc.user_id === callerId) throw new HttpError(403, "You can't open your own documents for review.");
    await db.from("sensitive_access_log").insert({ actor_id: callerId, action: "view_identity", subject_type: "verification_document", subject_id: doc.id, purpose: "Verification review" });
    const { data, error } = await db.storage.from("verification-docs").createSignedUrl(doc.storage_path, 60);
    if (error || !data) throw new HttpError(502, "The document could not be opened right now.");
    return jsonResponse({ url: data.signedUrl, expiresInSeconds: 60 });
  } catch (e) { return errorResponse(e); }
});
