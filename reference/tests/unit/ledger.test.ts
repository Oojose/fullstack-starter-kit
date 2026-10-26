import { describe, it, expect } from "vitest";
import {
  acct, planTransfer, planBatch, balanceOf, walletBalances, fundEscrowTransfers, settlementTransfers, refundTransfer,
  reserveTransfer, releaseReservationTransfer, reservationToEscrowTransfer, reconcile, type LedgerEntry,
} from "../../supabase/functions/_shared/ledger";
import { allocateContract } from "../../supabase/functions/_shared/allocation";

const C = "NGN";
const apply = (l: LedgerEntry[], t: Parameters<typeof planBatch>[1]) => { const r = planBatch(l, t); return { ledger: [...l, ...r.entries], ...r }; };

function fundedOrder() {
  let l: LedgerEntry[] = [];
  l = apply(l, fundEscrowTransfers({ orderId: "ord_1", amountMinor: 1_050_000, currency: C, rail: "card", key: "pay_1" })).ledger;
  return l;
}
const alloc = () => allocateContract({ dealValueMinor: 1_000_000, deliveryFeeMinor: 50_000, feePayer: "buyer_pays", platformBps: 500, dealAgentBps: 200, hasDealAgent: true });
const settle = (l: LedgerEntry[], sid = "set_1") => apply(l, settlementTransfers({ escrowRef: "ord_1", allocation: alloc(), payees: { seller: "sel", delivery_agent: "agt", deal_agent: "brk" }, currency: C, settlementId: sid, orderId: "ord_1" }));

describe("double-entry ledger", () => {
  it("every transfer is a debit + a credit of the same amount", () => {
    const r = planTransfer([], { from: acct.bank, to: acct.available("u"), amountMinor: 500, currency: C, entryType: "wallet_topup", idempotencyKey: "k1" });
    expect(r.entries).toHaveLength(2);
    expect(r.entries.map((e) => e.direction).sort()).toEqual(["credit", "debit"]);
    expect(r.entries[0]!.amountMinor).toBe(r.entries[1]!.amountMinor);
  });
  it("funding an order puts the money in escrow, not in anyone's wallet", () => {
    const l = fundedOrder();
    expect(balanceOf(l, acct.escrow("ord_1"), C)).toBe(1_050_000);
    expect(walletBalances(l, "sel", C).availableMinor).toBe(0);
  });
  it("settlement pays each party their own, auditable entry and empties the escrow exactly", () => {
    const { ledger } = settle(fundedOrder());
    expect(balanceOf(ledger, acct.escrow("ord_1"), C)).toBe(0);
    expect(walletBalances(ledger, "agt", C).availableMinor).toBe(50_000);
    expect(walletBalances(ledger, "brk", C).availableMinor).toBe(20_000);
    expect(walletBalances(ledger, "sel", C).availableMinor).toBe(1_000_000 - 50_000 - 20_000 - 0 + 0 - 0);
    expect(ledger.filter((e) => e.settlementId === "set_1" && e.direction === "credit").map((e) => e.entryType).sort()).toEqual(["deal_agent_commission", "delivery_agent_fee", "platform_fee", "seller_payout"]);
    expect(reconcile(ledger)).toEqual([]);
  });
  it("a repeated settlement command pays nobody twice (idempotency)", () => {
    const once = settle(fundedOrder());
    const twice = settle(once.ledger);
    expect(twice.entries).toHaveLength(0);
    expect(twice.duplicate).toBe(true);
    expect(walletBalances(twice.ledger, "sel", C).availableMinor).toBe(walletBalances(once.ledger, "sel", C).availableMinor);
  });
  it("cannot pay out more than escrow holds — all-or-nothing", () => {
    const l = apply([], fundEscrowTransfers({ orderId: "ord_1", amountMinor: 100, currency: C, rail: "card", key: "x" })).ledger;
    expect(() => settle(l)).toThrow(/Insufficient/);
    expect(balanceOf(l, acct.escrow("ord_1"), C)).toBe(100);
  });
  it("a refund returns escrow to the buyer's available balance", () => {
    const l = apply(fundedOrder(), [refundTransfer({ escrowRef: "ord_1", buyerId: "buy", amountMinor: 1_050_000, currency: C, key: "r1" })]).ledger;
    expect(walletBalances(l, "buy", C).availableMinor).toBe(1_050_000);
    expect(balanceOf(l, acct.escrow("ord_1"), C)).toBe(0);
  });
  it("rejects zero, negative, fractional and same-account transfers", () => {
    const base = { from: acct.bank, to: acct.available("u"), currency: C, entryType: "wallet_topup" as const, idempotencyKey: "k" };
    for (const amountMinor of [0, -5, 1.5]) expect(() => planTransfer([], { ...base, amountMinor })).toThrow();
    expect(() => planTransfer([], { ...base, to: acct.bank, amountMinor: 5 })).toThrow();
  });
  it("users can never go negative", () => {
    expect(() => planTransfer([], { from: acct.available("u"), to: acct.reserved("u"), amountMinor: 1, currency: C, entryType: "wallet_reservation", idempotencyKey: "z" })).toThrow(/Insufficient/);
  });
});

describe("wallet reservations (spec §19)", () => {
  const funded = () => apply([], [{ from: acct.bank, to: acct.available("cli"), amountMinor: 500_000, currency: C, entryType: "wallet_topup", idempotencyKey: "top1" }]).ledger;
  it("reserving moves money from available to reserved; reserved money cannot be reserved again", () => {
    const l = apply(funded(), [reserveTransfer({ userId: "cli", amountMinor: 300_000, currency: C, key: "src1" })]).ledger;
    expect(walletBalances(l, "cli", C)).toMatchObject({ availableMinor: 200_000, reservedMinor: 300_000, withdrawableMinor: 200_000 });
    expect(() => apply(l, [reserveTransfer({ userId: "cli", amountMinor: 300_000, currency: C, key: "src2" })])).toThrow(/Insufficient/);
  });
  it("releasing returns it; an approved quote moves it into escrow", () => {
    let l = apply(funded(), [reserveTransfer({ userId: "cli", amountMinor: 300_000, currency: C, key: "src1" })]).ledger;
    const released = apply(l, [releaseReservationTransfer({ userId: "cli", amountMinor: 300_000, currency: C, key: "src1" })]).ledger;
    expect(walletBalances(released, "cli", C).availableMinor).toBe(500_000);
    l = apply(l, [reservationToEscrowTransfer({ userId: "cli", sourcingId: "src_1", amountMinor: 300_000, currency: C, key: "src1" })]).ledger;
    expect(balanceOf(l, acct.escrow("src_1"), C)).toBe(300_000);
    expect(walletBalances(l, "cli", C).reservedMinor).toBe(0);
  });
});

describe("reconciliation", () => {
  it("flags an out-of-balance transaction and duplicate keys", () => {
    const l = settle(fundedOrder()).ledger;
    expect(reconcile(l)).toEqual([]);
    const tampered = l.map((e, i) => (i === 3 ? { ...e, amountMinor: e.amountMinor + 1 } : e));
    expect(reconcile(tampered).length).toBeGreaterThan(0);
    expect(reconcile([...l, l[0]!]).some((p) => /Duplicate/.test(p))).toBe(true);
  });
  it("fuzz: random funding/settlement/refund sequences always reconcile to zero", () => {
    let s = 7; const r = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    let l: LedgerEntry[] = [];
    for (let n = 0; n < 300; n++) {
      const deal = 10_000 + Math.floor(r() * 5_000_000), fee = Math.floor(r() * Math.min(80_000, deal / 4)), id = `o${n}`;
      const a = allocateContract({ dealValueMinor: deal, deliveryFeeMinor: fee, feePayer: "split", platformBps: 500, dealAgentBps: 100, hasDealAgent: true });
      l = apply(l, fundEscrowTransfers({ orderId: id, amountMinor: a.escrowMinor, currency: C, rail: "bank_transfer", key: id })).ledger;
      l = r() > 0.2
        ? apply(l, settlementTransfers({ escrowRef: id, allocation: a, payees: { seller: "s", delivery_agent: "a", deal_agent: "b" }, currency: C, settlementId: `st_${id}`, orderId: id })).ledger
        : apply(l, [refundTransfer({ escrowRef: id, buyerId: "buyer", amountMinor: a.escrowMinor, currency: C, key: id })]).ledger;
    }
    expect(reconcile(l)).toEqual([]);
  });
});
