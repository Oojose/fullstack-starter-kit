import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("retired legacy withdrawal endpoint", () => {
  it("is a no-op retirement response and contains no payment or wallet mutation code", () => {
    const source = readFileSync("supabase/functions/request-withdrawal/index.ts", "utf8");
    expect(source).toContain("status: 410");
    expect(source).toContain("LEGACY_WITHDRAWAL_RETIRED");
    expect(source).toContain("../_shared/cors.ts");
    expect(source).not.toContain("ledger_post");
    expect(source).not.toContain("initiateTransfer");
    expect(source).not.toContain("paymentProvider");
    expect(source).not.toContain("Paystack");
  });

  it("requires gateway JWT verification in Supabase configuration", () => {
    const config = readFileSync("supabase/config.toml", "utf8");
    const section = config.match(/\[functions\.request-withdrawal\]([\s\S]*?)(?=\n\[|$)/);
    expect(section?.[1]).toContain("verify_jwt = true");
  });
});
