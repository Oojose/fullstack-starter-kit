import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";
import { normalizePhone, maskPhone, whatsappInviteLink } from "../shared/phone";
import { decideAutoPayout, autopayKey, isAutopayKey } from "../shared/autoPayoutRules";
import { planSelection, SELECTION_MODES } from "../shared/deliverySelection";
import { transporterBadge, payoutStatusText, validAccountNumber } from "../features/transporters/helpers";

const read = (rel: string) => readFixture(rel);

describe("phone numbers", () => {
  it("normalises Nigerian and international formats to E.164", () => {
    expect(normalizePhone("0803 123 4567")).toBe("+2348031234567");
    expect(normalizePhone("0803-123-4567")).toBe("+2348031234567");
    expect(normalizePhone("2348031234567")).toBe("+2348031234567");
    expect(normalizePhone("+234 803 123 4567")).toBe("+2348031234567");
    expect(normalizePhone("+44 7700 900123")).toBe("+447700900123");
  });
  it("rejects things that aren't phone numbers", () => {
    for (const bad of ["", "abc", "12345", "0603 123 4567", "080312345", "+0123456789", null, undefined]) expect(normalizePhone(bad)).toBe(null);
  });
  it("masks and builds invite links without leaking more than needed", () => {
    expect(maskPhone("+2348031234567")).toBe("+234••••567");
    expect(whatsappInviteLink("+2348031234567", "Hi there")).toBe("https://wa.me/2348031234567?text=Hi%20there");
  });
  it("the database and the app normalise the same way", () => {
    const sql = read("../../supabase/migrations/20261030120000_transporters_and_auto_payout.sql");
    for (const piece of ["^\\+[1-9][0-9]{7,14}$", "^0[789][01][0-9]{8}$", "^234[789][01][0-9]{8}$"]) expect(sql).toContain(piece);
  });
});

describe("when the transporter is paid automatically", () => {
  const base = { amountMinor: 150_000, currency: "NGN", maxMinor: 20_000_000, configEnabled: true, providerReady: true, transporterAutoPayout: true, hasVerifiedBankAccount: true, previous: [] as { status: string }[] };
  it("sends when everything is in place", () => { expect(decideAutoPayout(base)).toEqual({ action: "send", attempt: 1 }); });
  it("never pays twice, but allows a retry after a failure", () => {
    expect(decideAutoPayout({ ...base, previous: [{ status: "processing" }] })).toMatchObject({ action: "skip", reason: "already_paid_or_in_flight" });
    expect(decideAutoPayout({ ...base, previous: [{ status: "completed" }] })).toMatchObject({ action: "skip", reason: "already_paid_or_in_flight" });
    expect(decideAutoPayout({ ...base, previous: [{ status: "failed" }] })).toEqual({ action: "send", attempt: 2 });
    expect(decideAutoPayout({ ...base, previous: [{ status: "failed" }, { status: "rejected" }] })).toEqual({ action: "send", attempt: 3 });
  });
  it("skips, with a plain reason, when it shouldn't send", () => {
    const why = (o: object) => { const d = decideAutoPayout({ ...base, ...o }); return d.action === "skip" ? d.reason : "sent"; };
    expect(why({ amountMinor: 0 })).toBe("nothing_to_pay");
    expect(why({ currency: "USD" })).toBe("unsupported_currency");
    expect(why({ transporterAutoPayout: false })).toBe("not_enabled_for_transporter");
    expect(why({ configEnabled: false })).toBe("disabled");
    expect(why({ providerReady: false })).toBe("provider_not_connected");
    expect(why({ hasVerifiedBankAccount: false })).toBe("no_payout_account");
    expect(why({ amountMinor: 20_000_001 })).toBe("over_limit");
    expect(why({ amountMinor: 20_000_000 })).toBe("sent");
    expect(why({ amountMinor: 12.5 })).toBe("nothing_to_pay");   // minor units must be whole numbers
  });
  it("uses a reference that is unique per order and attempt", () => {
    const k = autopayKey("11111111-2222-3333-4444-555555555555", 2);
    expect(k).toBe("autopay:11111111-2222-3333-4444-555555555555:2");
    expect(isAutopayKey(k)).toBe(true);
    expect(isAutopayKey("wd:something")).toBe(false);
  });
});

describe("choosing a transporter you know", () => {
  it("is a mode of its own, with no eligibility screening", () => {
    expect(SELECTION_MODES).toContain("seller_known");
    expect(planSelection({ mode: "seller_known", selectedAgentId: "a1", eligibleIds: [] })).toEqual({ action: "assign_known", agentId: "a1" });
    expect(planSelection({ mode: "seller_known", selectedAgentId: null, eligibleIds: [] })).toMatchObject({ action: "error" });
  });
  it("the other modes still screen for eligibility", () => {
    expect(planSelection({ mode: "seller_selects", selectedAgentId: "a1", eligibleIds: [] })).toMatchObject({ action: "error" });
    expect(planSelection({ mode: "seller_selects", selectedAgentId: "a1", eligibleIds: ["a1"] })).toEqual({ action: "offer_agent", agentId: "a1" });
  });
});

describe("what people are told", () => {
  it("labels on-app, off-app and paid-automatically transporters", () => {
    expect(transporterBadge({ managed: false, claimed: false, hasPayout: false, autoPayout: false, bankName: null, accountLast4: null })).toMatchObject({ label: "On TES", detail: "Paid into their TES wallet" });
    expect(transporterBadge({ managed: true, claimed: false, hasPayout: false, autoPayout: false, bankName: null, accountLast4: null }).label).toBe("Not on the app yet");
    expect(transporterBadge({ managed: true, claimed: false, hasPayout: true, autoPayout: true, bankName: "GTBank", accountLast4: "4321" }).detail).toContain("GTBank ••••4321");
    expect(transporterBadge({ managed: true, claimed: true, hasPayout: true, autoPayout: true, bankName: "GTBank", accountLast4: "4321" }).label).toBe("On TES");
  });
  it("describes the payout in words", () => {
    expect(payoutStatusText({ payoutStatus: "completed" })).toContain("Paid");
    expect(payoutStatusText({ payoutStatus: "processing" })).toContain("Waiting for the bank");
    expect(payoutStatusText({ orderStatus: "FUNDED", hasPayout: false })).toContain("Add their bank account");
    expect(payoutStatusText({ orderStatus: "FUNDED", hasPayout: true })).toContain("paid automatically");
    expect(payoutStatusText({ orderStatus: "SETTLED", hasPayout: false })).toContain("Add their bank account");
  });
  it("accepts only 10-digit account numbers", () => {
    expect(validAccountNumber("0123456789")).toBe(true);
    expect(validAccountNumber("0123 456 789")).toBe(true);
    expect(validAccountNumber("12345")).toBe(false);
    expect(validAccountNumber("01234567890")).toBe(false);
  });
});

// Server-side properties, pinned by reading the code (the functions and SQL could not be executed where this was written).
describe("transporter and payout rules (static checks)", () => {
  const fn = (p: string) => read(`../../supabase/functions/${p}`);
  it("legacy wallet withdrawal is retired and cannot invoke a payout provider", () => {
    const withdrawal = fn("request-withdrawal/index.ts");
    expect(withdrawal).toContain("LEGACY_WITHDRAWAL_RETIRED");
    expect(withdrawal).toContain("status: 410");
    expect(withdrawal).not.toMatch(/ledger_post|initiateTransfer|resolveAccount/);
  });
  it("off-platform payout entry remains disabled until separately approved", () => {
    const source = fn("set-transporter-payout/index.ts");
    expect(source).toContain("PAYSTACK_RETIRED");
    expect(source).toContain("}, 410)");
    expect(source).not.toMatch(/resolveAccount\(|initiateTransfer\(|ledger_post_batch/);
  });
  it("settlement starts the payout but can never be broken by it", () => {
    const s = fn("_shared/settleOrder.ts");
    expect(s).toMatch(/try \{ await tryAutoPayout\([^)]*\); \}\s*catch/);
    expect(s.indexOf("recordOrderTransition")).toBeLessThan(s.indexOf("tryAutoPayout("));   // only after the order is settled and recorded
  });
  it("the automatic payout reserves the money before asking the bank, and never throws into callers", () => {
    const a = fn("_shared/autoPayout.ts");
    expect(a.indexOf("holdTransfer(")).toBeLessThan(a.indexOf("initiateTransfer("));
    expect(a.indexOf("resolveAccount(")).toBeLessThan(a.indexOf("initiateTransfer("));
    expect(a).toMatch(/NEVER throws into settlement/);
    expect(a).toMatch(/outcome_unknown/);
  });
  it("a seller can only choose transporters from their own list, and the order must still be FUNDED and untaken", () => {
    const d = fn("_shared/deliveryAssignment.ts");
    expect(d).toMatch(/from\("known_transporters"\)[\s\S]*eq\("owner_id", sellerId\)/);
    expect(d).toMatch(/\.eq\("status", "FUNDED"\)\.is\("agent_id", null\)/);
  });
  it("only a seller may record delivery for an off-app transporter, and receipt is still the buyer's", () => {
    const m = fn("mark-order-delivered/index.ts");
    expect(m).toMatch(/order\.seller_id !== actorId/);
    expect(m).toMatch(/seller_attested_off_app_transporter/);
    expect(m).not.toMatch(/settleOrder/);
  });
  it("off-platform transporter account creation remains disabled and authenticated", () => {
    const source = fn("add-transporter/index.ts");
    expect(source).toContain("await getCallerId(req)");
    expect(source).toMatch(/return jsonResponse\(\{ error: .*account creation is disabled.*\}, 409\)/i);
    expect(source).not.toMatch(/auth\.admin\.createUser|ledger_post_batch|initiateTransfer/);
  });
  it("the address book and generated accounts can't be written by signed-in users directly", () => {
    const sql = read("../../supabase/migrations/20261030120000_transporters_and_auto_payout.sql");
    expect(sql).toMatch(/revoke insert, update, delete on known_transporters from authenticated, anon/);
    expect(sql).toMatch(/revoke all on function public\._find_agent_by_phone\(text\) from public, anon, authenticated/);
    expect(sql).not.toMatch(/grant execute[^;]*\banon\b/);
  });
});
