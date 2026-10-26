import { describe, it, expect } from "vitest";
import { nextVerification, reviewProblem, canReceiveOffers, validateSourcerProfile, validateSourcerWeights, validateCategorySchema, schemaDiff, filterAudit, type SourcerProfileInput } from "../../supabase/functions/_shared/governance";
import { DEFAULT_SOURCER_WEIGHTS, rankSourcers, SEED_MARKETS, type SourcerCandidate } from "../../supabase/functions/_shared/sourcerMatching";
import { DEFAULT_CATEGORY_SCHEMAS, type CategorySchema } from "../../supabase/functions/_shared/categorySchemas";

describe("sourcer verification lifecycle", () => {
  it("a sourcer can only submit; ops decide", () => {
    expect(nextVerification("unverified", "submit")).toBe("pending");
    expect(nextVerification("rejected", "submit")).toBe("pending");
    expect(nextVerification("verified", "submit")).toBeNull();
    expect(nextVerification("pending", "approve")).toBe("verified");
    expect(nextVerification("unverified", "approve")).toBeNull();     // can't skip review
    expect(nextVerification("verified", "suspend")).toBe("suspended");
    expect(nextVerification("suspended", "reinstate")).toBe("verified");
    expect(nextVerification("suspended", "submit")).toBeNull();        // a suspended Sourcer can't self-resubmit
  });
  it("non-ops can never approve, reject, suspend or reinstate", () => {
    for (const a of ["approve", "reject", "suspend", "reinstate"] as const) expect(reviewProblem("pending", a, "x", false)).toBe("Only TES operations can do that.");
    expect(reviewProblem("unverified", "submit", null, false)).toBeNull();
  });
  it("reject and suspend need a written reason", () => {
    expect(reviewProblem("pending", "reject", "  ", true)).toMatch(/Explain why/);
    expect(reviewProblem("verified", "suspend", "", true)).toMatch(/Explain why/);
    expect(reviewProblem("pending", "approve", "", true)).toBeNull();
    expect(reviewProblem("unverified", "approve", "", true)).toMatch(/can't be approved/);
  });
  it("rejected and suspended are never offered work", () => {
    expect(canReceiveOffers("rejected")).toBe(false); expect(canReceiveOffers("suspended")).toBe(false);
    expect(canReceiveOffers("unverified")).toBe(true); expect(canReceiveOffers("pending")).toBe(true); expect(canReceiveOffers("verified")).toBe(true);
    const mk = (id: string, v: SourcerCandidate["verificationStatus"]): SourcerCandidate => ({ id, name: id, verificationStatus: v, categories: ["electronics"], areas: [{ marketId: "mkt_computer_village", country: "NG", state: "Lagos", lga: null, city: null, radiusKm: null }], languages: ["en"], handling: [], isAvailable: true, stats: { offered: 0, accepted: 0, rejected: 0, expired: 0, cancelledAfterAccept: 0, completed: 0, failed: 0, disputes: 0, avgResponseMinutes: null, rating: null, activeJobs: 0, lastFailureAt: null } });
    const market = SEED_MARKETS.find((m) => m.id === "mkt_computer_village")!;
    const ranked = rankSourcers([mk("a", "verified"), mk("b", "suspended"), mk("c", "rejected"), mk("d", "unverified")], { category: "electronics", market, country: "NG", state: "Lagos", lga: null, city: null, languages: [], handling: [], requireVerified: false });
    expect(ranked.map((r) => r.candidate.id).sort().join(",")).toBe("a,d");
  });
});

const good: SourcerProfileInput = { displayName: "Ngozi E.", categories: ["electronics"], languages: ["en", "yo"], handling: [], isAvailable: true, areas: [{ marketId: "mkt_computer_village", country: "NG", state: "Lagos", lga: null, city: null, radiusKm: null }] };
const cats = DEFAULT_CATEGORY_SCHEMAS.map((c) => c.id), mkts = SEED_MARKETS.map((m) => m.id);
describe("sourcer profile validation", () => {
  it("accepts a good profile", () => expect(Object.keys(validateSourcerProfile(good, cats, mkts))).toHaveLength(0));
  it("explains each problem", () => {
    expect(validateSourcerProfile({ ...good, displayName: " " }, cats, mkts).displayName).toBeDefined();
    expect(validateSourcerProfile({ ...good, categories: [] }, cats, mkts).categories).toBeDefined();
    expect(validateSourcerProfile({ ...good, categories: ["weapons"] }, cats, mkts).categories).toMatch(/doesn't exist/);
    expect(validateSourcerProfile({ ...good, languages: ["xx"] }, cats, mkts).languages).toBeDefined();
    expect(validateSourcerProfile({ ...good, areas: [] }, cats, mkts).areas).toBeDefined();
    expect(validateSourcerProfile({ ...good, areas: [{ ...good.areas[0]!, marketId: "mkt_nope" }] }, cats, mkts).area_0).toMatch(/directory/);
    expect(validateSourcerProfile({ ...good, areas: [{ ...good.areas[0]!, radiusKm: 900 }] }, cats, mkts).area_0).toMatch(/radius/);
    expect(validateSourcerProfile({ ...good, areas: [good.areas[0]!, good.areas[0]!] }, cats, mkts).area_1).toMatch(/twice/);
  });
});

describe("sourcer weights", () => {
  it("accepts defaults; rejects negatives, NaN, bad timeout", () => {
    expect(validateSourcerWeights(DEFAULT_SOURCER_WEIGHTS)).toBeNull();
    expect(validateSourcerWeights({ ...DEFAULT_SOURCER_WEIGHTS, rating: -1 })).toMatch(/rating/);
    expect(validateSourcerWeights({ ...DEFAULT_SOURCER_WEIGHTS, marketMatch: NaN })).toMatch(/marketMatch/);
    expect(validateSourcerWeights({ ...DEFAULT_SOURCER_WEIGHTS, offerTimeoutMinutes: 0 })).toMatch(/timeout/);
    expect(validateSourcerWeights({ ...DEFAULT_SOURCER_WEIGHTS, maxWorkload: 2.5 })).toMatch(/whole number/);
  });
});

describe("category schema validation", () => {
  const base: CategorySchema = { id: "furniture", label: "Furniture", allowCustomAttributes: true, fields: [
    { key: "material", label: "Material", type: "select", required: true, options: ["wood", "metal"] },
    { key: "woodType", label: "Wood type", type: "text", showIf: { key: "material", equals: "wood" } },
  ] };
  it("the shipped defaults are all valid", () => { for (const s of DEFAULT_CATEGORY_SCHEMAS) expect(validateCategorySchema(s)).toHaveLength(0); });
  it("accepts a good new schema; rejects duplicate id when new", () => {
    expect(validateCategorySchema(base, { isNew: true, existingIds: cats })).toHaveLength(0);
    expect(validateCategorySchema({ ...base, id: "food" }, { isNew: true, existingIds: cats }).join(" ")).toMatch(/already exists/);
  });
  it("catches bad ids, duplicate keys, thin selects, forward and unknown dependencies", () => {
    expect(validateCategorySchema({ ...base, id: "Bad Id" }).join(" ")).toMatch(/category id/);
    expect(validateCategorySchema({ ...base, fields: [base.fields[0]!, { ...base.fields[0]! }] }).join(" ")).toMatch(/used twice/);
    expect(validateCategorySchema({ ...base, fields: [{ key: "a", label: "A", type: "select", options: ["x"] }] }).join(" ")).toMatch(/at least two options/);
    expect(validateCategorySchema({ ...base, fields: [base.fields[1]!, base.fields[0]!] }).join(" ")).toMatch(/comes before|doesn't exist|before it/);
    expect(validateCategorySchema({ ...base, fields: [base.fields[0]!, { ...base.fields[1]!, showIf: { key: "ghost", equals: "x" } }] }).join(" ")).toMatch(/doesn't exist/);
    expect(validateCategorySchema({ ...base, fields: [base.fields[0]!, { ...base.fields[1]!, showIf: { key: "material", equals: "glass" } }] }).join(" ")).toMatch(/isn't one of/);
    expect(validateCategorySchema({ id: "general", label: "General", allowCustomAttributes: true, fields: [{ key: "a", label: "A", type: "text", required: true }] }).join(" ")).toMatch(/fallback/);
  });
  it("diff reports added, removed and changed fields", () => {
    const after: CategorySchema = { ...base, fields: [{ ...base.fields[0]!, required: false }, { key: "colour", label: "Colour", type: "text" }] };
    expect(schemaDiff(base, after)).toEqual({ added: ["colour"], removed: ["woodType"], changed: ["material"] });
  });
});

describe("audit filtering", () => {
  const rows = [
    { id: "1", at: "t", actorId: "a", actorName: "Admin", action: "FEE_RULE_PUBLISHED", entityType: "fee_rule", entityId: "x1", summary: "Base fee 500" },
    { id: "2", at: "t", actorId: "a", actorName: "Admin", action: "SOURCER_APPROVED", entityType: "sourcer", entityId: "u9", summary: "Approved Kemi" },
  ];
  it("filters by type, action and free text", () => {
    expect(filterAudit(rows, { entityType: "sourcer" })).toHaveLength(1);
    expect(filterAudit(rows, { query: "kemi" })[0]!.id).toBe("2");
    expect(filterAudit(rows, { action: "FEE_RULE_PUBLISHED" })[0]!.id).toBe("1");
    expect(filterAudit(rows, {})).toHaveLength(2);
  });
});
