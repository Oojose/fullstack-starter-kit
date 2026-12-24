import { getEscrowPayEnvironment } from "./escrowpayEnvironment.ts";
const BASE = "https://production-business-api.escrowpay.app/api/v1";

export class EscrowPayError extends Error {
  constructor(message: string, public status = 502, public code?: string) { super(message); }
}
export type EscrowPayClient = {
  request<T = Record<string, unknown>>(path: string, options?: { method?: string; body?: unknown; idempotencyKey?: string }): Promise<T>;
  transaction(id: string): Promise<Record<string, unknown>>;
};

export function createEscrowPayClient(apiKey: string, fetcher: typeof fetch = fetch, environment?: "test" | "live"): EscrowPayClient {
  // The provider credential-context endpoint is authoritative; never infer environment from a key prefix.
  if (!apiKey.trim()) throw new EscrowPayError("EscrowPay server credentials are missing.", 503, "credentials_missing");

  async function rawRequest<T = Record<string, unknown>>(path: string, options: { method?: string; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json", "X-API-Key": apiKey };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
    let response: Response;
    try {
      response = await fetcher(`${BASE}${path}`, {
        method: options.method ?? "GET", headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new EscrowPayError("EscrowPay could not be reached; the operation outcome may be unknown.", 503, "provider_unreachable");
    }
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!response.ok) {
      const detail = typeof payload?.message === "string" ? payload.message : "EscrowPay rejected the request.";
      throw new EscrowPayError(detail, response.status >= 400 && response.status < 500 ? 409 : 502, "provider_rejected");
    }
    return (payload ?? {}) as T;
  }

  const expectedEnvironment = getEscrowPayEnvironment(environment);

  async function assertConfiguredBook(): Promise<void> {
    const context = await rawRequest<Record<string, unknown>>("/credential-context");
    const data = (context.data && typeof context.data === "object" ? context.data : context) as Record<string, unknown>;
    if (data.environment !== expectedEnvironment) throw new EscrowPayError(`The EscrowPay credential is not confirmed as ${expectedEnvironment}. No operation was sent.`, 403, "environment_mismatch");
  }

  return {
    async request<T = Record<string, unknown>>(path: string, options: { method?: string; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
      // The merchant credential context is checked before every non-context API call.
      if (path !== "/credential-context") await assertConfiguredBook();
      return rawRequest<T>(path, options);
    },
    async transaction(id: string) {
      await assertConfiguredBook();
      return unwrapData(await rawRequest<Record<string, unknown>>(`/transactions/${encodeURIComponent(id)}`));
    },
  };
}

export function unwrapData(payload: Record<string, unknown>): Record<string, unknown> {
  return (payload.data && typeof payload.data === "object" ? payload.data : payload) as Record<string, unknown>;
}
