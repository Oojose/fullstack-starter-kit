import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { readFixture } from "./readFixture";
import { normalizePhone, maskPhone, whatsappInviteLink } from "../shared/phone";
import { planSelection, SELECTION_MODES } from "../shared/deliverySelection";
import { transporterBadge } from "../features/transporters/helpers";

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
  it("keeps the transporter status clear without exposing bank payout details", () => {
    expect(transporterBadge({ managed: false, claimed: false })).toMatchObject({ label: "On TES", detail: expect.stringContaining("EscrowPay") });
    expect(transporterBadge({ managed: true, claimed: false }).label).toBe("Not on TES");
    expect(transporterBadge({ managed: true, claimed: false }).detail).toContain("claim a TES account");
    expect(transporterBadge({ managed: true, claimed: true }).label).toBe("On TES");
  });
});

// Server-side properties, pinned by reading the code (the functions and SQL could not be executed where this was written).
describe("transporter and payout rules (static checks)", () => {
  const fn = (p: string) => read(`../../supabase/functions/${p}`);
  it("legacy wallet withdrawal endpoint is removed", () => {
    expect(existsSync("supabase/functions/request-withdrawal/index.ts")).toBe(false);
  });
  it("legacy off-platform payout endpoint is removed", () => {
    expect(existsSync("supabase/functions/set-transporter-payout/index.ts")).toBe(false);
  });
  it("settlement never triggers a legacy bank payout", () => {
    const s = fn("_shared/settleOrder.ts");
    expect(s).not.toContain("tryAutoPayout");
    expect(s).not.toContain("autoPayout.ts");
    expect(existsSync("supabase/functions/_shared/autoPayout.ts")).toBe(false);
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
  it("removes bank payout data from the transporter address book RPC", () => {
    const sql = read("../../supabase/migrations/20261224130000_remove_legacy_transporter_payout_surface.sql");
    expect(sql).toContain("drop column if exists auto_payout");
    expect(sql).toContain("revoke all on function public.my_transporters() from public, anon");
    expect(sql).not.toContain("bank_name");
    expect(sql).not.toContain("account_last4");
  });
  it("the address book and generated accounts can't be written by signed-in users directly", () => {
    const sql = read("../../supabase/migrations/20261030120000_transporters_and_auto_payout.sql");
    expect(sql).toMatch(/revoke insert, update, delete on known_transporters from authenticated, anon/);
    expect(sql).toMatch(/revoke all on function public\._find_agent_by_phone\(text\) from public, anon, authenticated/);
    expect(sql).not.toMatch(/grant execute[^;]*\banon\b/);
  });
});
