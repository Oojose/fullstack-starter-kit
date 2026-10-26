/** HMAC-SHA256 verification for Meta (WhatsApp) webhooks: header `X-Hub-Signature-256: sha256=<hex>` over the RAW body. Constant-time compare. */
function toHex(buf: ArrayBuffer): string { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }

export async function hmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** False when the secret or header is missing, malformed or does not match. Never "trusts anyway". */
export async function verifyMetaSignature(secret: string | undefined, header: string | null, rawBody: string): Promise<boolean> {
  if (!secret || !header || !header.startsWith("sha256=")) return false;
  return constantTimeEqual(await hmacSha256Hex(secret, rawBody), header.slice(7).toLowerCase());
}
