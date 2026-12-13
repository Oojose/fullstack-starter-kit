import { describe, expect, it, vi } from "vitest";
import { createEscrowPayClient, EscrowPayError } from "../../supabase/functions/_shared/escrowpayClient";

describe("EscrowPay sandbox client", () => {
  it("rejects live credentials before making any request", () => {
    const fetcher = vi.fn();
    expect(() => createEscrowPayClient("ep_live_sk_not_for_tests", fetcher)).toThrow(EscrowPayError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("checks credential context before each API operation", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { environment: "test" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "TXN_TEST_1" } }), { status: 200 }));
    const client = createEscrowPayClient("ep_test_sk_example", fetcher);
    const result = await client.request("/transactions", { method: "POST", body: { amount_minor: 100 } });
    expect(result).toEqual({ data: { id: "TXN_TEST_1" } });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][0]).toContain("/credential-context");
    expect(fetcher.mock.calls[1][0]).toContain("/transactions");
  });

  it("blocks the operation when credential context is live", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { environment: "live" } }), { status: 200 })
    );
    const client = createEscrowPayClient("ep_test_sk_example", fetcher);
    await expect(client.request("/transactions", { method: "POST", body: {} })).rejects.toMatchObject({ code: "environment_mismatch" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("uses the exact provider transaction id path and checks the test book", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { environment: "test" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "TXN_TEST_2", status: "funded" } }), { status: 200 }));
    const client = createEscrowPayClient("ep_test_sk_example", fetcher);
    await expect(client.transaction("TXN_TEST_2")).resolves.toMatchObject({ id: "TXN_TEST_2", status: "funded" });
    expect(fetcher.mock.calls[1][0]).toContain("/transactions/TXN_TEST_2");
  });
});
