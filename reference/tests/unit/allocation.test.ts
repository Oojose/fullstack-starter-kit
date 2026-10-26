import { describe, it, expect } from "vitest";
import { allocateContract, allocateSourcing } from "../../supabase/functions/_shared/allocation";
import type { FeePayer } from "../../supabase/functions/_shared/settlement";

const sum = (l: { amountMinor: number }[]) => l.reduce((a, x) => a + x.amountMinor, 0);
const PAYERS: FeePayer[] = ["seller_pays", "buyer_pays", "split", "platform_absorbs"];
function rng(seed: number) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296); }

describe("allocateContract (seller / deal agent / delivery agent / platform)", () => {
  it("pays the deal agent from the seller's side and keeps conservation", () => {
    const r = allocateContract({ dealValueMinor: 1_000_000, deliveryFeeMinor: 50_000, feePayer: "seller_pays", platformBps: 500, dealAgentBps: 250, hasDealAgent: true, hasDeliveryAgent: true });
    const by = Object.fromEntries(r.lines.map((l) => [l.role, l.amountMinor]));
    expect(by.deal_agent).toBe(25_000);
    expect(by.delivery_agent).toBe(50_000);
    expect(by.seller).toBe(1_000_000 - 50_000 - 50_000 - 25_000);
    expect(sum(r.lines)).toBe(r.escrowMinor);
  });
  it("no deal agent and no delivery agent: nothing is invented, the fee stays with the platform", () => {
    const r = allocateContract({ dealValueMinor: 100_000, deliveryFeeMinor: 5_000, feePayer: "seller_pays", platformBps: 500, hasDeliveryAgent: false });
    expect(r.lines.map((l) => l.role)).toEqual(["seller", "platform"]);
    expect(sum(r.lines)).toBe(r.escrowMinor);
  });
  it("refuses a commission that would push the seller negative", () => {
    expect(() => allocateContract({ dealValueMinor: 10_000, deliveryFeeMinor: 9_000, feePayer: "seller_pays", platformBps: 500, dealAgentBps: 9_000, hasDealAgent: true })).toThrow();
  });
  it("fuzz: conservation holds across 20,000 random contracts", () => {
    const r = rng(42);
    for (let i = 0; i < 20_000; i++) {
      const deal = 1_000 + Math.floor(r() * 50_000_000), fee = Math.floor(r() * Math.min(deal / 4, 2_000_000));
      try {
        const a = allocateContract({ dealValueMinor: deal, deliveryFeeMinor: fee, feePayer: PAYERS[Math.floor(r() * 4)]!, platformBps: Math.floor(r() * 1_500), dealAgentBps: Math.floor(r() * 800), hasDealAgent: r() > 0.5, hasDeliveryAgent: r() > 0.2 });
        if (sum(a.lines) !== a.escrowMinor || a.lines.some((l) => l.role !== "platform" && l.amountMinor < 0)) throw new Error("conservation or sign violated");
      } catch (e: any) { if (!/exceed|negative|refusing/.test(String(e.message))) throw e; }
    }
  });
});

describe("allocateSourcing (client ↔ Sourcer contract)", () => {
  const i = { goodsCostMinor: 800_000, sourcerFeeMinor: 40_000, deliveryFeeMinor: 15_000, platformFeeMinor: 10_000 };
  it("client total is the sum of every component", () => { expect(allocateSourcing(i).clientTotalMinor).toBe(865_000); });
  it("the Sourcer is paid goods + fee and OWES the external seller — TES does not pay the market seller", () => {
    const a = allocateSourcing(i);
    expect(a.lines.find((l) => l.role === "sourcer")!.amountMinor).toBe(840_000);
    expect(a.sourcerOwesExternalSellerMinor).toBe(800_000);
    expect(a.lines.some((l) => l.role === "seller")).toBe(false);
    expect(sum(a.lines)).toBe(a.clientTotalMinor);
  });
  it("charges are recognised by the platform and conservation still holds", () => {
    const a = allocateSourcing({ ...i, chargesMinor: 6_000 });
    expect(sum(a.lines)).toBe(a.clientTotalMinor);
  });
  it("rejects floats and negatives", () => {
    expect(() => allocateSourcing({ ...i, goodsCostMinor: 10.5 })).toThrow();
    expect(() => allocateSourcing({ ...i, sourcerFeeMinor: -1 })).toThrow();
  });
});
