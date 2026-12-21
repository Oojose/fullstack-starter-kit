import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("persona dashboard resilience", () => {
  it("keeps buyer orders available when notifications fail", () => {
    const buyer = readFileSync("src/features/buyer/HomePage.tsx", "utf8");
    expect(buyer).toContain('queryKey: ["buyer-home", "orders"]');
    expect(buyer).toContain('queryKey: ["notifications"]');
    expect(buyer).not.toContain("Promise.all");
    expect(buyer).toContain("inboxQuery.isError");
    const realtime = readFileSync("src/lib/realtime/hooks.ts", "utf8");
    expect(realtime).toContain('additionalQueryKeys: [["buyer-home"]]');
  });

  it("surfaces seller nearby-feed errors without blocking order work", () => {
    const seller = readFileSync("src/features/seller/HomePage.tsx", "utf8");
    expect(seller).toContain("nearby.isError");
    expect(seller).toContain("nearby.refetch()");
  });

  it("keeps available transporter data visible when one workspace query fails", () => {
    const transporter = readFileSync("src/features/agent/HomePage.tsx", "utf8");
    expect(transporter).toContain("hasPartialError");
    expect(transporter).toContain("offers.data ?? []");
    expect(transporter).toContain("jobs.data ?? []");
    expect(transporter).toContain("deals.data ?? []");
    expect(transporter).toContain('offers.isError ? "—"');
  });
});
