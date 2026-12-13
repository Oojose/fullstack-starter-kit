/**
 * EscrowPay -> TES webhook receiver (pure; I/O is injected so it can be tested without a network or database).
 * Contract: EscrowPay-Signature: t=<unix>,v1=<hex>, where v1 = HMAC-SHA256(whsec_..., "<t>." + raw body bytes).
 *
 * This is an INBOX ONLY: it verifies and records. It never changes a payment, order or ledger row. A processor must
 * later read rows with processing_status = 'received' and confirm each one with GET /transactions/{id} before acting.
 */
export const TOLERANCE_SECONDS = 300;
export const MAX_BODY_BYTES = 256 * 1024;

export interface InboxRow {
  provider_name: "escrowpay";
  provider_event_id: string;
  event_type: string;
  provider_transaction_id: string | null;
  payload_digest: string;
  processing_status: "received";
}
export interface WebhookDeps {
  /** Current secret first; the previous secret only during EscrowPay's 24h rotation overlap. */
  secrets: string[];
  nowSeconds(): number;
  record(row: InboxRow): Promise<"stored" | "duplicate">;
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySignature(raw: Uint8Array, header: string | null, secrets: string[], now: number): Promise<boolean> {
  if (!header) return false;
  let t = "";
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    if (k === "v1") sigs.push(v.toLowerCase());
  }
  if (!/^\d{1,12}$/.test(t) || !sigs.length || Math.abs(now - Number(t)) > TOLERANCE_SECONDS) return false;
  const prefix = enc.encode(`${t}.`);
  const message = new Uint8Array(prefix.length + raw.length);
  message.set(prefix);
  message.set(raw, prefix.length);
  let ok = false;
  for (const secret of secrets.filter(Boolean)) {
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const expected = hex(await crypto.subtle.sign("HMAC", key, message));
    for (const s of sigs) ok = safeEqual(expected, s) || ok;
  }
  return ok;
}

export async function handleWebhook(req: Request, deps: WebhookDeps): Promise<Response> {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!deps.secrets.some(Boolean)) return new Response("Not configured", { status: 503 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.length > MAX_BODY_BYTES) return new Response("Too large", { status: 413 });
  if (!(await verifySignature(raw, req.headers.get("EscrowPay-Signature"), deps.secrets, deps.nowSeconds()))) {
    return new Response("Invalid signature", { status: 401 });
  }

  // deno-lint-ignore no-explicit-any
  let event: any;
  try { event = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response("Bad payload", { status: 400 }); }
  if (typeof event?.id !== "string" || !event.id || typeof event.type !== "string" || !event.type) {
    return new Response("Bad payload", { status: 400 });
  }
  // The header is not signed, so the signed body id is authoritative; a disagreement is rejected.
  const headerId = req.headers.get("EscrowPay-Event-Id");
  if (headerId && headerId !== event.id) return new Response("Event id mismatch", { status: 400 });

  const txn = event.object === "transaction" ? event.object_id : event.data?.transaction_id;
  try {
    const result = await deps.record({
      provider_name: "escrowpay",
      provider_event_id: event.id,
      event_type: event.type,
      provider_transaction_id: typeof txn === "string" && txn ? txn : null,
      payload_digest: hex(await crypto.subtle.digest("SHA-256", raw)),
      processing_status: "received",
    });
    return new Response(result === "duplicate" ? "Duplicate" : "OK", { status: 200 });
  } catch {
    console.error("escrowpay webhook: could not record event");
    return new Response("Retry", { status: 500 }); // 5xx on purpose so EscrowPay retries
  }
}
