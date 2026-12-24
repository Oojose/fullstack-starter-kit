import { describe, expect, it } from "vitest";
import { getEscrowPayEnvironment } from "../../supabase/functions/_shared/escrowpayEnvironment";

describe("EscrowPay environment selection", () => {
  it("defaults to test so existing deployments remain sandbox-only", () => {
    expect(getEscrowPayEnvironment("test")).toBe("test");
    expect(getEscrowPayEnvironment("")).toBe("test");
  });
  it("accepts live only when explicitly configured", () => {
    expect(getEscrowPayEnvironment("live")).toBe("live");
  });
  it("fails closed for invalid environment values", () => {
    expect(() => getEscrowPayEnvironment("production")).toThrow("ESCROWPAY_ENV");
    expect(() => getEscrowPayEnvironment("")).not.toThrow();
  });
});
