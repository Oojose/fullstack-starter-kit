import { describe, it, expect } from "vitest";
import { allocateSettlement, toMinor, type FeePayer } from "../../supabase/functions/_shared/settlement";
import { computeInspectionEnd, canDispute, releaseReason } from "../../supabase/functions/_shared/inspection";

const PAYERS: FeePayer[] = ["seller_pays", "buyer_pays", "split", "platform_absorbs"];

describe("allocateSettlement", () => {
  it("seller pays: seller nets deal - commission - fee", () => {
    const r = allocateSettlement({ dealValueMinor: 100_000, deliveryFeeMinor: 5_000, feePayer: "seller_pays", commissionBps: 500 });
    expect(r).toMatchObject({ escrowMinor: 100_000, sellerMinor: 90_000, agentMinor: 5_000, platformMinor: 5_000 });
  });
  it("buyer pays: escrow includes the fee, seller only loses commission", () => {
    const r = allocateSettlement({ dealValueMinor: 100_000, deliveryFeeMinor: 5_000, feePayer: "buyer_pays", commissionBps: 500 });
    expect(r).toMatchObject({ escrowMinor: 105_000, sellerMinor: 95_000, platformMinor: 5_000 });
  });
  it("split with an odd fee gives the spare unit to the seller, deterministically", () => {
    const r = allocateSettlement({ dealValueMinor: 10_000, deliveryFeeMinor: 101, feePayer: "split", commissionBps: 0 });
    expect(r.buyerFeeShareMinor).toBe(50);
    expect(r.sellerFeeShareMinor).toBe(51);
  });
  it("platform absorbing a fee bigger than its commission records a NEGATIVE platform line", () => {
    const r = allocateSettlement({ dealValueMinor: 10_000, deliveryFeeMinor: 2_000, feePayer: "platform_absorbs", commissionBps: 500 });
    expect(r.platformMinor).toBe(500 - 2_000);
    expect(r.agentMinor).toBe(2_000);
  });
  it("refuses a negative seller payout", () => {
    expect(() => allocateSettlement({ dealValueMinor: 1_000, deliveryFeeMinor: 5_000, feePayer: "seller_pays", commissionBps: 500 })).toThrow(/negative/);
  });
  it("rejects floats and negatives", () => {
    expect(() => allocateSettlement({ dealValueMinor: 10.5, deliveryFeeMinor: 0, feePayer: "split", commissionBps: 0 })).toThrow();
    expect(() => allocateSettlement({ dealValueMinor: 10, deliveryFeeMinor: -1, feePayer: "split", commissionBps: 0 })).toThrow();
  });
  it("toMinor avoids float drift (1.15 NGN = 115 kobo)", () => { expect(toMinor(1.15)).toBe(115); expect(toMinor(0.1 + 0.2)).toBe(30); });

  it("fuzz: seller + agent + platform === escrow across 20,000 random contracts", () => {
    let seed = 123456789;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    let checked = 0;
    for (let n = 0; n < 20_000; n++) {
      const dealValueMinor = Math.floor(rnd() * 50_000_000) + 1;
      const input = {
        dealValueMinor, deliveryFeeMinor: Math.floor(rnd() * Math.min(dealValueMinor, 500_000)),
        feePayer: PAYERS[Math.floor(rnd() * 4)]!, commissionBps: Math.floor(rnd() * 2_000),
      };
      try {
        const r = allocateSettlement(input);
        expect(r.sellerMinor + r.agentMinor + r.platformMinor).toBe(r.escrowMinor);
        expect(r.sellerMinor).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(r.platformMinor)).toBe(true);
        checked++;
      } catch (e) { expect(String(e)).toMatch(/negative/); }
    }
    expect(checked).toBeGreaterThan(15_000);
  });
});

describe("inspection window", () => {
  const delivered = new Date("2026-10-14T10:00:00Z");
  const end = computeInspectionEnd(delivered, 24);
  it("ends exactly hours after delivery", () => expect(end.toISOString()).toBe("2026-10-15T10:00:00.000Z"));
  it("dispute allowed 1ms before expiry", () => expect(canDispute(end, new Date(end.getTime() - 1))).toBe(true));
  it("dispute rejected AT expiry — and release is allowed at the same instant (no overlap, no gap)", () => {
    expect(canDispute(end, end)).toBe(false);
    expect(releaseReason({ endsAt: end, now: end, buyerAgreed: false })).toBe("window_expired");
  });
  it("silence inside the window is never agreement", () => {
    expect(releaseReason({ endsAt: end, now: new Date(end.getTime() - 1), buyerAgreed: false })).toBeNull();
  });
  it("explicit agreement releases early", () => {
    expect(releaseReason({ endsAt: end, now: delivered, buyerAgreed: true })).toBe("buyer_agreed");
  });
  it("no window recorded -> cannot dispute or auto-release", () => {
    expect(canDispute(null, delivered)).toBe(false);
    expect(releaseReason({ endsAt: null, now: delivered, buyerAgreed: false })).toBeNull();
  });
});

import { allocateDisputeResolution } from "../../supabase/functions/_shared/settlement";
describe("allocateDisputeResolution", () => {
  it("full release to seller: agent paid, seller gets the pool minus commission, buyer nothing", () => {
    const r = allocateDisputeResolution({ escrowMinor: 100_000, deliveryFeeMinor: 5_000, sellerBps: 10_000, commissionBps: 500 });
    expect(r).toEqual({ buyerMinor: 0, sellerMinor: 90_250, agentMinor: 5_000, platformMinor: 4_750 });
  });
  it("full refund: buyer gets everything except the agent's fee, platform takes no commission", () => {
    const r = allocateDisputeResolution({ escrowMinor: 100_000, deliveryFeeMinor: 5_000, sellerBps: 0, commissionBps: 500 });
    expect(r).toEqual({ buyerMinor: 95_000, sellerMinor: 0, agentMinor: 5_000, platformMinor: 0 });
  });
  it("agent fee is capped at escrow", () => {
    const r = allocateDisputeResolution({ escrowMinor: 1_000, deliveryFeeMinor: 5_000, sellerBps: 5_000, commissionBps: 500 });
    expect(r.agentMinor).toBe(1_000);
    expect(r.buyerMinor + r.sellerMinor + r.platformMinor).toBe(0);
  });
  it("fuzz: all four lines always sum to escrow", () => {
    let seed = 987654321;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let n = 0; n < 20_000; n++) {
      const escrowMinor = Math.floor(rnd() * 80_000_000);
      const r = allocateDisputeResolution({ escrowMinor, deliveryFeeMinor: Math.floor(rnd() * 600_000), sellerBps: Math.floor(rnd() * 10_001), commissionBps: Math.floor(rnd() * 2_001) });
      expect(r.buyerMinor + r.sellerMinor + r.agentMinor + r.platformMinor).toBe(escrowMinor);
      expect(Math.min(r.buyerMinor, r.sellerMinor, r.agentMinor, r.platformMinor)).toBeGreaterThanOrEqual(0);
    }
  });
});

import { allocateSourcingSettlement, allocateSourcingRefund } from "../../supabase/functions/_shared/sourcingSettlement";
describe("allocateSourcingSettlement", () => {
  const base = { quotedGoodsMinor: 8_000_000, sourcerFeeMinor: 500_000, deliveryFeeMinor: 200_000, platformFeeMinor: 0, hasDeliveryAgent: false };
  it("the saving goes back to the client; the Sourcer is reimbursed the ACTUAL cost plus their fee and self-delivery fee", () => {
    const r = allocateSourcingSettlement({ ...base, actualGoodsMinor: 7_500_000 });
    expect(r.escrowMinor).toBe(8_700_000); expect(r.savingMinor).toBe(500_000);
    expect(r.lines.find((l) => l.role === "sourcer")!.amountMinor).toBe(7_500_000 + 500_000 + 200_000);
    expect(r.lines.find((l) => l.role === "client_refund")!.amountMinor).toBe(500_000);
  });
  it("no saving → no refund line; a delivery agent gets the delivery fee instead of the Sourcer", () => {
    const r = allocateSourcingSettlement({ ...base, actualGoodsMinor: 8_000_000, hasDeliveryAgent: true, platformFeeMinor: 100_000 });
    expect(r.lines.some((l) => l.role === "client_refund")).toBe(false);
    expect(r.lines.find((l) => l.role === "delivery_agent")!.amountMinor).toBe(200_000);
    expect(r.lines.find((l) => l.role === "sourcer")!.amountMinor).toBe(8_500_000);
  });
  it("refuses a purchase cost above the approved quote", () => { expect(() => allocateSourcingSettlement({ ...base, actualGoodsMinor: 8_000_001 })).toThrow(/higher than the approved quote/); });
  it("full refund returns the entire escrow to the client", () => { expect(allocateSourcingRefund(8_700_000)).toEqual([{ role: "client_refund", amountMinor: 8_700_000, entryType: "refund" }]); });
  it("fuzz: lines always sum to escrow", () => {
    let seed = 42; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let n = 0; n < 20_000; n++) {
      const quoted = Math.floor(rnd() * 90_000_000);
      const r = allocateSourcingSettlement({ quotedGoodsMinor: quoted, actualGoodsMinor: Math.floor(rnd() * (quoted + 1)), sourcerFeeMinor: Math.floor(rnd() * 5_000_000), deliveryFeeMinor: Math.floor(rnd() * 800_000), platformFeeMinor: Math.floor(rnd() * 300_000), hasDeliveryAgent: rnd() > 0.5 });
      expect(r.lines.reduce((a, l) => a + l.amountMinor, 0)).toBe(r.escrowMinor);
    }
  });
});

import { verifyWebhookSignature, parseChargeSuccess, matchesIntent, validateTopUpAmount, safeEqual, providerConfig } from "../../supabase/functions/_shared/paymentProvider";
import { createHmac } from "node:crypto";
describe("payment provider safety rules", () => {
  const secret = "sk_test_secret"; const body = JSON.stringify({ event: "charge.success", data: { id: 99, status: "success", reference: "tes_topup_1", amount: 500000, currency: "NGN" } });
  const sign = (b: string, s = secret) => createHmac("sha512", s).update(b).digest("hex");
  it("accepts a correctly signed webhook", async () => { expect(await verifyWebhookSignature(body, sign(body), secret)).toBe(true); });
  it("rejects a tampered body, a wrong key and a missing signature", async () => {
    expect(await verifyWebhookSignature(body.replace("500000", "900000000"), sign(body), secret)).toBe(false);
    expect(await verifyWebhookSignature(body, sign(body, "other"), secret)).toBe(false);
    expect(await verifyWebhookSignature(body, null, secret)).toBe(false);
  });
  it("parses only successful, well-formed charges", () => {
    expect(parseChargeSuccess(JSON.parse(body))).toEqual({ reference: "tes_topup_1", amountMinor: 500000, currency: "NGN", providerEventId: "99" });
    expect(parseChargeSuccess({ event: "charge.failed", data: {} })).toBeNull();
    expect(parseChargeSuccess({ event: "charge.success", data: { status: "success", reference: "r", amount: -5, currency: "NGN" } })).toBeNull();
    expect(parseChargeSuccess({ event: "charge.success", data: { status: "success", reference: "r", amount: 1.5, currency: "NGN" } })).toBeNull();
    expect(parseChargeSuccess(null)).toBeNull();
  });
  it("credits only when amount AND currency match the intent we created", () => {
    expect(matchesIntent({ amountMinor: 500000, currency: "NGN" }, { amount_minor: 500000, currency: "NGN" })).toBe(true);
    expect(matchesIntent({ amountMinor: 500001, currency: "NGN" }, { amount_minor: 500000, currency: "NGN" })).toBe(false);
    expect(matchesIntent({ amountMinor: 500000, currency: "USD" }, { amount_minor: 500000, currency: "NGN" })).toBe(false);
  });
  it("limits top-up size and rejects non-integers", () => {
    expect(validateTopUpAmount(5_000)).toMatch(/minimum/); expect(validateTopUpAmount(600_000_000)).toMatch(/maximum/);
    expect(validateTopUpAmount(10.5)).toMatch(/valid/); expect(validateTopUpAmount(200_000)).toBeNull();
  });
  it("is OFF unless the provider and key are both configured; safeEqual is exact", () => {
    expect(providerConfig({ get: () => undefined })).toBeNull();
    expect(providerConfig({ get: (k) => (k === "PAYMENT_PROVIDER" ? "paystack" : undefined) })).toBeNull();
    expect(providerConfig({ get: (k) => ({ PAYMENT_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: "k" } as Record<string, string>)[k] })).not.toBeNull();
    expect(safeEqual("abc", "abc")).toBe(true); expect(safeEqual("abc", "abd")).toBe(false); expect(safeEqual("abc", "ab")).toBe(false);
  });
});

import { allocateSourcingDispute } from "../../supabase/functions/_shared/sourcingSettlement";
describe("allocateSourcingDispute", () => {
  it("0% is a full refund, 100% pays the Sourcer in full, 50% splits (odd unit to the client)", () => {
    expect(allocateSourcingDispute({ escrowMinor: 1_000, sourcerPercent: 0 })).toEqual({ sourcerMinor: 0, clientMinor: 1_000 });
    expect(allocateSourcingDispute({ escrowMinor: 1_000, sourcerPercent: 100 })).toEqual({ sourcerMinor: 1_000, clientMinor: 0 });
    expect(allocateSourcingDispute({ escrowMinor: 1_001, sourcerPercent: 50 })).toEqual({ sourcerMinor: 500, clientMinor: 501 });
  });
  it("rejects out-of-range percentages and fuzz-conserves the escrow", () => {
    expect(() => allocateSourcingDispute({ escrowMinor: 10, sourcerPercent: 101 })).toThrow(); expect(() => allocateSourcingDispute({ escrowMinor: 10, sourcerPercent: -1 })).toThrow();
    let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let n = 0; n < 20_000; n++) { const e = Math.floor(rnd() * 90_000_000); const r = allocateSourcingDispute({ escrowMinor: e, sourcerPercent: Math.floor(rnd() * 10_001) / 100 }); expect(r.sourcerMinor + r.clientMinor).toBe(e); expect(r.sourcerMinor).toBeGreaterThanOrEqual(0); }
  });
});
