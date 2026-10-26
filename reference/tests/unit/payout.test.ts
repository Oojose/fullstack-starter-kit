import { describe, it, expect } from "vitest";
import { planBatch, walletBalances, reconcile, fundEscrowTransfers, acct, type LedgerEntry } from "../../supabase/functions/_shared/ledger";
import { holdTransfer, completeTransfer, releaseTransfer, reverseTransfer, planOutcome, parseTransferEvent, payoutReference, withdrawalIdFromReference, payoutsEnabled, isStuck } from "../../supabase/functions/_shared/payout";

const U = "user-1", W = "11111111-2222-3333-4444-555555555555";
const topUp = (ledger: LedgerEntry[], n: number) => [...ledger, ...planBatch(ledger, [{ from: acct.bank, to: acct.available(U), amountMinor: n, currency: "NGN", entryType: "wallet_topup", idempotencyKey: `t${n}` }]).entries];
const post = (ledger: LedgerEntry[], t: Parameters<typeof planBatch>[1]) => [...ledger, ...planBatch(ledger, t).entries];
const bal = (l: LedgerEntry[]) => walletBalances(l, U, "NGN");
const args = { userId: U, withdrawalId: W, amountMinor: 6_000, currency: "NGN" };

describe("withdrawal money rules on the real ledger", () => {
  it("a request HOLDS the money: it leaves 'available' (can't be spent twice) but isn't withdrawn yet", () => {
    const l = post(topUp([], 10_000), [holdTransfer(args)]);
    expect(bal(l)).toMatchObject({ availableMinor: 4_000, pendingMinor: 6_000, withdrawnMinor: 0 });
  });
  it("success moves the hold out to the bank and counts as withdrawn", () => {
    const l = post(post(topUp([], 10_000), [holdTransfer(args)]), [completeTransfer(args)]);
    expect(bal(l)).toMatchObject({ availableMinor: 4_000, pendingMinor: 0, withdrawnMinor: 6_000 });
    expect(reconcile(l)).toEqual([]);
  });
  it("failure gives the whole hold back", () => {
    const l = post(post(topUp([], 10_000), [holdTransfer(args)]), [releaseTransfer(args)]);
    expect(bal(l)).toMatchObject({ availableMinor: 10_000, pendingMinor: 0, withdrawnMinor: 0 });
  });
  it("a reversal AFTER success returns the money to the wallet", () => {
    const l = post(post(post(topUp([], 10_000), [holdTransfer(args)]), [completeTransfer(args)]), [reverseTransfer(args)]);
    expect(bal(l).availableMinor).toBe(10_000); expect(reconcile(l)).toEqual([]);
  });
  it("can't hold more than is available", () => { expect(() => post(topUp([], 1_000), [holdTransfer(args)])).toThrow(); });
  it("replaying an event can never move money twice (idempotent keys)", () => {
    let l = post(topUp([], 10_000), [holdTransfer(args)]);
    l = post(l, [completeTransfer(args)]); const before = l.length; l = post(l, [completeTransfer(args)]);
    expect(l.length).toBe(before); expect(bal(l).withdrawnMinor).toBe(6_000);
  });
});

describe("what a provider outcome means", () => {
  it("success completes; failure or reversal before completion releases the hold", () => {
    expect(planOutcome("processing", "success")).toEqual({ next: "completed", action: "complete" });
    expect(planOutcome("processing", "failed")).toEqual({ next: "failed", action: "release" });
    expect(planOutcome("requested", "reversed")).toEqual({ next: "failed", action: "release" });
  });
  it("a late reversal returns the money; a repeated success does nothing; final states ignore everything", () => {
    expect(planOutcome("completed", "reversed")).toEqual({ next: "failed", action: "reverse" });
    expect(planOutcome("completed", "success").action).toBe("none"); expect(planOutcome("completed", "failed").action).toBe("none");
    for (const s of ["failed", "rejected"] as const) for (const o of ["success", "failed", "reversed"] as const) expect(planOutcome(s, o).action).toBe("none");
  });
});

describe("transfer webhook parsing, references, switches", () => {
  it("parses the three transfer events and rejects everything else", () => {
    expect(parseTransferEvent({ event: "transfer.success", data: { id: 7, reference: "tes_wd_x", amount: 600000, currency: "ngn" } })).toEqual({ outcome: "success", reference: "tes_wd_x", amountMinor: 600000, currency: "NGN", providerEventId: "transfer.success:7" });
    expect(parseTransferEvent({ event: "transfer.reversed", data: { reference: "r", amount: 5, currency: "NGN" } })!.outcome).toBe("reversed");
    expect(parseTransferEvent({ event: "charge.success", data: { reference: "r", amount: 5, currency: "NGN" } })).toBeNull();
    expect(parseTransferEvent({ event: "transfer.success", data: { reference: "r", amount: -1, currency: "NGN" } })).toBeNull();
    expect(parseTransferEvent({ event: "transfer.success", data: { amount: 5, currency: "NGN" } })).toBeNull();
  });
  it("the provider reference round-trips to the withdrawal id and rejects anything else", () => {
    expect(payoutReference(W)).toBe("tes_wd_11111111222233334444555555555555"); expect(withdrawalIdFromReference(payoutReference(W))).toBe(W);
    expect(withdrawalIdFromReference("tes_topup_abc")).toBeNull(); expect(withdrawalIdFromReference("tes_wd_zz")).toBeNull();
  });
  it("payouts are OFF unless the provider, the key AND the explicit enable flag are all set", () => {
    const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });
    expect(payoutsEnabled(env({}))).toBe(false);
    expect(payoutsEnabled(env({ PAYOUT_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: "k" }))).toBe(false);          // no explicit enable
    expect(payoutsEnabled(env({ PAYOUT_PROVIDER: "paystack", PAYOUTS_ENABLED: "true" }))).toBe(false);            // no key
    expect(payoutsEnabled(env({ PAYOUT_PROVIDER: "paystack", PAYOUTS_ENABLED: "true", PAYSTACK_SECRET_KEY: "k" }))).toBe(true);
  });
  it("a request is 'stuck' only while unresolved and past the grace period", () => {
    const now = new Date("2026-10-18T12:00:00Z"); const ago = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();
    expect(isStuck({ status: "processing", processedAt: ago(30), requestedAt: ago(31) }, now)).toBe(true);
    expect(isStuck({ status: "processing", processedAt: ago(3), requestedAt: ago(4) }, now)).toBe(false);
    expect(isStuck({ status: "completed", processedAt: ago(300), requestedAt: ago(301) }, now)).toBe(false);
  });
});
