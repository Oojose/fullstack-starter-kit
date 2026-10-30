import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CATALOG, OTHER_CATEGORY, suggestCategories, resolveCategoryId, cleanFreeText, coversRequest, categoriesByGroup } from "../shared/catalog";
import { isEligible, type SourcerCandidate, type SourcingRequestFacts } from "../shared/sourcerMatching";
import { DEFAULT_CATEGORY_SCHEMAS } from "../shared/categorySchemas";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("catalogue", () => {
  it("has unique ids, covers goods, market items and services, and always offers a way out", () => {
    const ids = CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of ["goods", "market", "services", "other"]) expect(CATALOG.some((c) => c.group === g)).toBe(true);
    expect(ids).toContain(OTHER_CATEGORY);
    expect(categoriesByGroup().length).toBe(4);
  });
  it("every catalogue id has a form schema (so existing category validation accepts it)", () => {
    for (const c of CATALOG) expect(DEFAULT_CATEGORY_SCHEMAS.some((s) => s.id === c.id)).toBe(true);
  });
  it("the database seed lists exactly the catalogue ids", () => {
    const sql = read("../../supabase/migrations/20261030100000_broad_catalogue.sql");
    const seeded = [...sql.matchAll(/^\s+\('([a-z0-9-]+)', '/gm)].map((m) => m[1]);
    expect(seeded.sort()).toEqual(CATALOG.map((c) => c.id).sort());
  });
  it("the Edge Function copies are identical to the app copies", () => {
    for (const f of ["catalog", "categorySchemas", "sourcerMatching", "sourcingEngine", "governance"]) expect(read(`../../supabase/functions/_shared/${f}.ts`)).toBe(read(`../shared/${f}.ts`));
  });
});

describe("free text", () => {
  it("cleans whitespace, control characters and length", () => {
    expect(cleanFreeText("  fresh \n\t tomatoes\u0007  ")).toBe("fresh tomatoes");
    expect(cleanFreeText("x".repeat(500), 200)).toHaveLength(200);
    expect(cleanFreeText(null)).toBe("");
  });
  it("never lets free text become a category id", () => {
    expect(resolveCategoryId("food")).toBe("food");
    expect(resolveCategoryId("'; drop table orders;--")).toBe(OTHER_CATEGORY);
    expect(resolveCategoryId(undefined)).toBe(OTHER_CATEGORY);
  });
  it("suggests sensible categories for what people type", () => {
    expect(suggestCategories("generator repair")[0]?.group).toBeDefined();
    expect(suggestCategories("fix my fridge").map((c) => c.id)).toEqual(expect.arrayContaining(["svc-repairs"]));
    expect(suggestCategories("5 crates of tomatoes").map((c) => c.id)).toContain("food");
    expect(suggestCategories("")).toEqual([]);
    expect(suggestCategories("zzzzqqq")).toEqual([]);
  });
});

describe("who can be offered a request", () => {
  it("category match, free-text match, open 'other' requests, and a real mismatch", () => {
    expect(coversRequest(["food"], [], "food", "rice").covers).toBe(true);
    expect(coversRequest(["food"], ["church uniforms"], "fashion", "Church uniforms for choir").covers).toBe(true);
    expect(coversRequest(["food"], [], OTHER_CATEGORY, "anything").covers).toBe(true);
    expect(coversRequest(["food"], [], "auto-parts", "brake pads").covers).toBe(false);
    expect(coversRequest(["general"], [], "auto-parts", "brake pads").covers).toBe(true);
  });
  const area = { marketId: null, country: "NG", state: "Lagos", lga: null, city: null, radiusKm: null };
  const cand = (categories: string[], offerings: string[] = []): SourcerCandidate => ({ id: "s", name: "S", verificationStatus: "verified", categories, offerings, areas: [area], languages: ["en"], handling: [], isAvailable: true, stats: { offered: 0, accepted: 0, rejected: 0, expired: 0, cancelledAfterAccept: 0, completed: 0, failed: 0, disputes: 0, avgResponseMinutes: null, rating: null, activeJobs: 0, lastFailureAt: null } });
  const req = (category: string, productText: string): SourcingRequestFacts => ({ category, productText, market: null, country: "NG", state: "Lagos", lga: null, city: null, languages: [], handling: [], requireVerified: false });
  it("isEligible honours offerings and 'other'", () => {
    expect(isEligible(cand(["food"]), req("auto-parts", "brake pads")).eligible).toBe(false);
    expect(isEligible(cand(["food"], ["brake pads"]), req("auto-parts", "Toyota brake pads")).eligible).toBe(true);
    expect(isEligible(cand(["food"]), req(OTHER_CATEGORY, "a custom thing")).eligible).toBe(true);
  });
});
