import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("trade and settlement language", () => {
  it("does not describe settled seller proceeds as a wallet payout", () => {
    const seller = readFileSync("src/features/seller/HomePage.tsx", "utf8");
    expect(seller).toContain("payout follows confirmed order settlement");
    expect(seller).not.toContain("paid to your wallet");
  });

  it("describes sourcing as provider-funded only after quote approval", () => {
    const sourcing = readFileSync("src/features/sourcing/pages.tsx", "utf8");
    expect(sourcing).toContain("Your budget is a ceiling; funds are collected through EscrowPay only after you approve a quote.");
    expect(sourcing).toContain("This is a budget ceiling, not a charge.");
    expect(sourcing).toContain("separate payee transactions");
    expect(sourcing).toContain("not available to spend or withdraw");
  });
});
