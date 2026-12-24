import { describe, expect, it, vi } from "vitest";
import { createEscrowPayClient } from "../../supabase/functions/_shared/escrowpayClient";
import { getEscrowPayEnvironment } from "../../supabase/functions/_shared/escrowpayEnvironment";

describe("EscrowPay environment selection", () => {
  it("defaults to test so existing deployments remain sandbox-only", () => {
    expect(getEscrowPayEnvironment()).toBe("test");
    expect(getEscrowPayEnvironment("test")).toBe("test");
  });
  it("accepts live only when explicitly configured", () => {
    expect(getEscrowPayEnvironment("live")).toBe("live");
  });
  it("fails closed for invalid environment values", () => {
    expect(() => getEscrowPayEnvironment("production")).toThrow("ESCROWPAY_ENV");
    expect(() => getEscrowPayEnvironment("")).toThrow("ESCROWPAY_ENV");
  });
  it("checks the configured credential context before sending a provider operation", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data: { environment: "test" } }), { status: 200 }));
    const client = createEscrowPayClient("server-test-key", mockFetch as unknown as typeof fetch, "test");
    await client.request("/transactions", { method: "POST", body: { amount: 100 } });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const request = mockFetch.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(request?.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses to send a live operation when the credential context is test", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ data: { environment: "test" } }), { status: 200 }));
    const client = createEscrowPayClient("server-key", mockFetch as unknown as typeof fetch, "live");
    await expect(client.request("/transactions", { method: "POST" })).rejects.toMatchObject({ code: "environment_mismatch" });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

});
