import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("trade and settlement language", () => {
  it("does not describe settled seller proceeds as a wallet payout", () => {
    const seller = readFileSync("src/features/seller/HomePage.tsx", "utf8");
    expect(seller).toContain("payout follows confirmed order settlement");
    expect(seller).not.toContain("paid to your wallet");
  });

  it("describes sourcing funds as reserved TES balance until quote approval", () => {
    const sourcing = readFileSync("src/features/sourcing/pages.tsx", "utf8");
    expect(sourcing).toContain("Available TES balance");
    expect(sourcing).toContain("available TES balance is reserved");
    expect(sourcing).toContain("released if nothing is bought");
  });
});
