import { describe, it, expect } from "vitest";
import { SOURCING_STATES, SOURCING_TRANSITIONS, SOURCING_TERMINAL, buildSourcingTransition, canTransition, SOURCING_LABEL } from "../../supabase/functions/_shared/sourcingStateMachine";
import { DEFAULT_CATEGORY_SCHEMAS, getCategorySchema, validateCategoryAttributes, visibleFields } from "../../supabase/functions/_shared/categorySchemas";
import { rankSourcers, isEligible, scoreSourcer, resolveMarket, SEED_MARKETS, DEFAULT_SOURCER_WEIGHTS, type SourcerCandidate, type SourcingRequestFacts } from "../../supabase/functions/_shared/sourcerMatching";

describe("sourcing state machine (spec §33)", () => {
  it("every state is defined and every transition target exists", () => {
    for (const s of SOURCING_STATES) { expect(SOURCING_TRANSITIONS[s]).toBeDefined(); for (const t of SOURCING_TRANSITIONS[s]) expect(SOURCING_STATES.includes(t)).toBe(true); }
  });
  it("follows the happy path end to end", () => {
    const path = ["DRAFT", "SUBMITTED", "MATCHING", "SOURCER_OFFERED", "SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING", "QUOTE_READY", "CLIENT_APPROVAL_REQUIRED", "FUNDED", "PROCUREMENT_IN_PROGRESS", "PURCHASED", "DELIVERY_PENDING", "IN_TRANSIT", "DELIVERED_PENDING_RECEIPT", "RECEIPT_CONFIRMED", "INSPECTION_PERIOD_ACTIVE", "SETTLEMENT_READY", "SETTLED", "CLOSED"] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
  });
  it("inspection is optional: receipt can go straight to settlement-ready", () => { expect(canTransition("RECEIPT_CONFIRMED", "SETTLEMENT_READY")).toBe(true); });
  it("no shortcut to money: nothing before FUNDED can reach purchase, delivery or settlement", () => {
    for (const s of ["DRAFT", "SUBMITTED", "MATCHING", "SOURCER_OFFERED", "SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING", "QUOTE_READY", "CLIENT_APPROVAL_REQUIRED"] as const)
      for (const t of ["PURCHASED", "DELIVERY_PENDING", "IN_TRANSIT", "SETTLEMENT_READY", "SETTLED"] as const) expect(canTransition(s, t)).toBe(false);
  });
  it("delivery can never jump to SETTLED without receipt", () => { for (const t of ["DELIVERED_PENDING_RECEIPT", "IN_TRANSIT"] as const) expect(canTransition(t, "SETTLED")).toBe(false); });
  it("terminal states have no exits", () => { for (const s of SOURCING_TERMINAL) expect(SOURCING_TRANSITIONS[s]).toHaveLength(0); });
  it("a rejected offer returns the request to the matching pool, with a reason", () => {
    expect(() => buildSourcingTransition({ from: "SOURCER_OFFERED", to: "MATCHING", actorId: "s1" })).toThrow(/reason is required/);
    const e = buildSourcingTransition({ from: "SOURCER_OFFERED", to: "MATCHING", actorId: "s1", reason: "Out of town today" });
    expect(e).toMatchObject({ from: "SOURCER_OFFERED", to: "MATCHING", actorId: "s1", reason: "Out of town today" });
  });
  it("every transition records actor, timestamp, previous/new state, reason and metadata", () => {
    const e = buildSourcingTransition({ from: "DRAFT", to: "SUBMITTED", actorId: "c1", metadata: { via: "app" }, now: new Date("2026-10-14T10:00:00Z") });
    expect(Object.keys(e).sort()).toEqual(["actorId", "at", "from", "metadata", "reason", "to"]);
    expect(e.at).toBe("2026-10-14T10:00:00.000Z");
  });
  it("rejects invalid moves with a clear message", () => { expect(() => buildSourcingTransition({ from: "DRAFT", to: "SETTLED", actorId: "x" })).toThrow(/Cannot move/); });
  it("has a plain-language label for every state", () => { for (const s of SOURCING_STATES) expect(SOURCING_LABEL[s].length).toBeGreaterThan(2); });
  it("deterministic edge cases: market seller raises the price, procurement fails, delivery fails", () => {
    expect(canTransition("PROCUREMENT_IN_PROGRESS", "NEGOTIATING")).toBe(true);
    expect(canTransition("PROCUREMENT_IN_PROGRESS", "PROCUREMENT_FAILED")).toBe(true);
    expect(canTransition("PROCUREMENT_FAILED", "REFUNDED")).toBe(true);
    expect(canTransition("DELIVERY_FAILED", "DELIVERY_PENDING")).toBe(true);
    expect(canTransition("SOURCER_ACCEPTED", "MATCHING")).toBe(true); // sourcer rejects after accepting
  });
});

describe("dynamic category forms (spec §18)", () => {
  it("electronics, food, meat and general goods exist and are data, not code", () => {
    expect(DEFAULT_CATEGORY_SCHEMAS.map((s) => s.id).sort()).toEqual(["electronics", "food", "general", "meat"]);
  });
  it("conditional fields appear only when relevant", () => {
    const e = getCategorySchema("electronics");
    expect(visibleFields(e, { condition: "used" }).some((f) => f.key === "warrantyMonths")).toBe(false);
    expect(visibleFields(e, { condition: "new" }).some((f) => f.key === "warrantyMonths")).toBe(true);
  });
  it("validates required fields, numbers and select options", () => {
    const m = getCategorySchema("meat");
    const bad = validateCategoryAttributes(m, { animal: "unicorn", weightKg: "0" });
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.errors).sort()).toEqual(["animal", "cut", "freshness", "weightKg"]);
    expect(validateCategoryAttributes(m, { animal: "goat", cut: "leg", weightKg: 5, freshness: "fresh" }).ok).toBe(true);
  });
  it("an unknown category falls back to general goods with custom attributes", () => {
    const g = getCategorySchema("spare-parts");
    expect(g.id).toBe("general");
    expect(validateCategoryAttributes(g, {}, [{ key: "Part number", value: "AB-12" }]).ok).toBe(true);
    expect(validateCategoryAttributes(g, {}, [{ key: "x", value: "" }]).ok).toBe(false);
    expect(validateCategoryAttributes(g, {}, [{ key: "Colour", value: "red" }, { key: "colour", value: "blue" }]).ok).toBe(false);
  });
  it("a new category needs no code change", () => {
    const custom = [...DEFAULT_CATEGORY_SCHEMAS, { id: "textiles", label: "Textiles", allowCustomAttributes: false, fields: [{ key: "fabric", label: "Fabric", type: "text" as const, required: true }] }];
    expect(validateCategoryAttributes(getCategorySchema("textiles", custom), {}).errors.fabric).toBeDefined();
  });
});

describe("market resolution (spec §34)", () => {
  it("resolves an exact market name", () => { expect(resolveMarket("tejuosho", SEED_MARKETS)).toMatchObject({ status: "exact" }); });
  it("asks for confirmation when only a partial match exists, never guessing", () => {
    expect(resolveMarket("wuse", SEED_MARKETS).status).toBe("exact");
    expect(resolveMarket("market", SEED_MARKETS).status).toBe("none"); // a bare word like "market" never picks one for the client
    const partial = resolveMarket("alab", SEED_MARKETS); // a single fuzzy hit still needs the client's confirmation
    expect(partial.status).toBe("ambiguous"); if (partial.status === "ambiguous") expect(partial.matches).toHaveLength(1);
    expect(resolveMarket("zzzz", SEED_MARKETS).status).toBe("none");
  });
  it("two markets with the same name stay ambiguous until the client picks", () => {
    const twin = [...SEED_MARKETS, { ...SEED_MARKETS[0]!, id: "mkt_tejuosho_2", state: "Ogun" }];
    expect(resolveMarket("Tejuosho", twin).status).toBe("ambiguous");
    expect(resolveMarket("Tejuosho", twin, { state: "Lagos" }).status).toBe("exact");
  });
  it("works for more than one country, not just Lagos", () => {
    expect(new Set(SEED_MARKETS.map((m) => m.country)).size).toBeGreaterThan(1);
    expect(new Set(SEED_MARKETS.map((m) => m.state)).size).toBeGreaterThan(3);
  });
});

const stats = (o: Partial<SourcerCandidate["stats"]> = {}) => ({ offered: 20, accepted: 16, rejected: 3, expired: 1, cancelledAfterAccept: 0, completed: 15, failed: 1, disputes: 0, avgResponseMinutes: 8, rating: 4.7, activeJobs: 1, lastFailureAt: null, ...o });
const tejuosho = SEED_MARKETS.find((m) => m.id === "mkt_tejuosho")!;
const sourcer = (id: string, o: Partial<SourcerCandidate> = {}): SourcerCandidate => ({ id, name: id, verificationStatus: "verified", categories: ["meat", "food"], areas: [{ marketId: "mkt_tejuosho", country: "NG", state: "Lagos", lga: "Surulere", city: "Yaba", radiusKm: null }], languages: ["en", "yo"], handling: ["cold_chain"], isAvailable: true, stats: stats(), ...o });
const req: SourcingRequestFacts = { category: "meat", market: tejuosho, country: "NG", state: "Lagos", lga: "Surulere", city: "Yaba", languages: ["en"], handling: [], requireVerified: false };

describe("sourcer matching and dispatch scoring (spec §20, §23)", () => {
  it("only offers to Sourcers who serve the market, cover the category and are available", () => {
    expect(isEligible(sourcer("ok"), req).eligible).toBe(true);
    expect(isEligible(sourcer("a", { isAvailable: false }), req).eligible).toBe(false);
    expect(isEligible(sourcer("b", { categories: ["electronics"] }), req).eligible).toBe(false);
    expect(isEligible(sourcer("c", { areas: [{ marketId: "mkt_ariaria", country: "NG", state: "Abia", lga: "Aba South", city: "Aba", radiusKm: null }] }), req).eligible).toBe(false);
  });
  it("does not assume the client's home location is the sourcing market", () => {
    const abuja = sourcer("abuja", { areas: [{ marketId: null, country: "NG", state: "FCT", lga: null, city: null, radiusKm: null }] });
    expect(isEligible(abuja, { ...req, state: "Lagos" }).eligible).toBe(false); // a client living in Abuja requesting Tejuosho gets Lagos Sourcers only
  });
  it("can require verified Sourcers and specific handling", () => {
    expect(isEligible(sourcer("u", { verificationStatus: "unverified" }), { ...req, requireVerified: true }).eligible).toBe(false);
    expect(isEligible(sourcer("n", { handling: [] }), { ...req, handling: ["cold_chain"] }).eligible).toBe(false);
  });
  it("ranks higher-performing Sourcers first, and lower performance reduces priority", () => {
    const r = rankSourcers([sourcer("weak", { stats: stats({ accepted: 5, completed: 4, failed: 6, rating: 3.0, disputes: 3 }) }), sourcer("strong"), sourcer("mid", { stats: stats({ rating: 4.0, accepted: 12 }) })], req);
    expect(r.map((x) => x.candidate.id)).toEqual(["strong", "mid", "weak"]);
    expect(r.map((x) => x.rank)).toEqual([1, 2, 3]);
  });
  it("a brand-new Sourcer is scored near neutral, not at the bottom (neutral prior)", () => {
    const fresh = scoreSourcer(sourcer("new", { stats: stats({ offered: 0, accepted: 0, rejected: 0, expired: 0, completed: 0, failed: 0, rating: null, avgResponseMinutes: null, activeJobs: 0 }) }), req, DEFAULT_SOURCER_WEIGHTS).score;
    const bad = scoreSourcer(sourcer("bad", { stats: stats({ accepted: 2, completed: 1, failed: 9, disputes: 5, rating: 2 }) }), req, DEFAULT_SOURCER_WEIGHTS).score;
    expect(fresh).toBeGreaterThan(bad);
  });
  it("the failure penalty decays, so it is never permanently punitive", () => {
    const now = new Date("2026-10-14T12:00:00Z");
    const recent = scoreSourcer(sourcer("r", { stats: stats({ lastFailureAt: "2026-10-14T06:00:00Z" }) }), req, DEFAULT_SOURCER_WEIGHTS, now).score;
    const old = scoreSourcer(sourcer("o", { stats: stats({ lastFailureAt: "2026-08-01T06:00:00Z" }) }), req, DEFAULT_SOURCER_WEIGHTS, now).score;
    const never = scoreSourcer(sourcer("n"), req, DEFAULT_SOURCER_WEIGHTS, now).score;
    expect(recent).toBeLessThan(old); expect(old).toBe(never);
  });
  it("heavier workload lowers priority", () => {
    expect(scoreSourcer(sourcer("busy", { stats: stats({ activeJobs: 5 }) }), req, DEFAULT_SOURCER_WEIGHTS).score).toBeLessThan(scoreSourcer(sourcer("free", { stats: stats({ activeJobs: 0 }) }), req, DEFAULT_SOURCER_WEIGHTS).score);
  });
  it("weights are configurable: zeroing a weight removes its influence", () => {
    const a = sourcer("a", { stats: stats({ rating: 5 }) }), b = sourcer("b", { stats: stats({ rating: 1 }) });
    const off = { ...DEFAULT_SOURCER_WEIGHTS, rating: 0 };
    expect(scoreSourcer(a, req, off).score).toBe(scoreSourcer(b, req, off).score);
    expect(scoreSourcer(a, req, DEFAULT_SOURCER_WEIGHTS).score).toBeGreaterThan(scoreSourcer(b, req, DEFAULT_SOURCER_WEIGHTS).score);
  });
  it("is deterministic: identical scores are ordered by id", () => {
    const r = rankSourcers([sourcer("b"), sourcer("a")], req);
    expect(r.map((x) => x.candidate.id)).toEqual(["a", "b"]);
  });
  it("exposes a score breakdown so ranking is explainable, not opaque", () => {
    const s = scoreSourcer(sourcer("x"), req, DEFAULT_SOURCER_WEIGHTS);
    expect(Object.keys(s.breakdown)).toContain("marketMatch");
    expect(Math.round(Object.values(s.breakdown).reduce((a, v) => a + v, 0) * 1000) / 1000).toBe(s.score);
  });
});

import { nearestMarket, resolveRequestMarket, SEED_MARKETS as MK } from "../../src/lib/sourcing";
describe("§34 request location → market", () => {
  it("maps a point to the nearest market within 30 km, else none", () => {
    const ikeja = { lat: 6.60, lng: 3.35 };
    expect(nearestMarket(ikeja, MK)?.market.id).toBe("mkt_computer_village");
    expect(nearestMarket({ lat: 0, lng: 0 }, MK)).toBeNull();
  });
  it("an explicit market always wins; auto-resolution says so", () => {
    expect(resolveRequestMarket({ marketId: "mkt_balogun", point: { lat: 6.60, lng: 3.35 } }, MK)).toMatchObject({ autoResolved: false, market: { id: "mkt_balogun" } });
    expect(resolveRequestMarket({ point: { lat: 6.60, lng: 3.35 } }, MK)).toMatchObject({ autoResolved: true, market: { id: "mkt_computer_village" } });
    expect(resolveRequestMarket({}, MK)).toEqual({ market: null, autoResolved: false, distanceKm: null });
  });
});
