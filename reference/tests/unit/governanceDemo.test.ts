import { describe, it, expect } from "vitest";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = mem(); g.sessionStorage = mem(); g.window = { addEventListener() {}, removeEventListener() {} };

import * as db from "../../src/lib/mock-db";
import { setPersonaId } from "../../src/lib/demo/identity";
import { DEFAULT_SOURCER_WEIGHTS } from "../../src/lib/sourcing";
const as = (id: string) => setPersonaId(id);
const rejects = async (p: Promise<unknown>, re: RegExp) => { let msg = ""; try { await p; } catch (e) { msg = (e as Error).message; } expect(msg).toMatch(re); };
const phone = { category: "electronics", productType: "Phone", quantity: 1, attributes: { brand: "Tecno", model: "Spark", condition: "new" }, marketId: "mkt_computer_village", currency: "NGN", maxBudget: 50_000, bargainingMode: "sourcer" as const };

describe("sourcer self-service and operations review", () => {
  it("only Sourcers have a Sourcer profile; a new profile can't self-verify", async () => {
    as("usr_buyer_1"); await rejects(db.saveMySourcerProfile({ displayName: "X Y", categories: ["food"], languages: ["en"], handling: [], isAvailable: true, areas: [{ marketId: null, country: "NG", state: "Lagos", lga: null, city: null, radiusKm: null }] }), /Only Sourcers/);
    as("usr_sourcer_3"); const p = (await db.getMySourcerProfile())!;
    expect(p.verification).toBe("unverified");
    const saved = await db.saveMySourcerProfile({ displayName: "Kemi Adeyemi", categories: ["electronics", "general"], languages: ["en", "yo"], handling: [], isAvailable: true, areas: p.areas });
    expect(saved.displayName).toBe("Kemi Adeyemi"); expect(saved.verification).toBe("unverified");
    await rejects(db.saveMySourcerProfile({ ...saved, categories: [] }), /at least one category/);
    await rejects(db.saveMySourcerProfile({ ...saved, categories: ["weapons"] }), /doesn't exist/);
  });
  it("submit needs a real description; then the profile is pending", async () => {
    as("usr_sourcer_3");
    await rejects(db.submitSourcerVerification("ok"), /a little about your business/);
    const p = await db.submitSourcerVerification("Stall B12 at Computer Village, 4 years selling phones; reference: Mr Ade.");
    expect(p.verification).toBe("pending"); expect(p.submittedAt).not.toBeNull();
    await rejects(db.submitSourcerVerification("Stall B12 at Computer Village again"), /can't be submitted/);   // already pending
  });
  it("ops review: reason required to reject, can't review yourself, outcome notifies the Sourcer", async () => {
    as("usr_sourcer_3"); await rejects(db.reviewSourcer("usr_sourcer_3", "approve", ""), /your own application/);
    as("usr_buyer_1");
    await rejects(db.reviewSourcer("usr_sourcer_3", "reject", "  "), /Explain why/);
    await rejects(db.reviewSourcer("usr_sourcer_1", "approve", ""), /can't be approved/);       // already verified
    const list = await db.listSourcerProfilesAdmin(); expect(list[0]!.verification).toBe("pending");   // queue: pending first
    await db.reviewSourcer("usr_sourcer_3", "reject", "Couldn't confirm the stall — please add a reference we can call.");
    as("usr_sourcer_3"); expect((await db.getMySourcerProfile())!.verification).toBe("rejected");
    expect((await db.listNotifications())[0]!.body).toMatch(/Couldn't confirm/);
    await db.submitSourcerVerification("Added a reference: Mr Ade, 0803 000 0000 — please call.");   // rejected may resubmit
    as("usr_buyer_1"); await db.reviewSourcer("usr_sourcer_3", "approve", "");
    as("usr_sourcer_3"); expect((await db.getMySourcerProfile())!.verification).toBe("verified");
  });
  it("a suspended Sourcer is never offered work, and can't undo it themselves", async () => {
    as("usr_buyer_2"); await db.reviewSourcer("usr_sourcer_1", "suspend", "Repeated no-shows at the market.");
    as("usr_sourcer_1"); await rejects(db.submitSourcerVerification("Please let me back in, I fixed it."), /can't be submitted/);
    await rejects(db.reviewSourcer("usr_sourcer_1", "reinstate", "me"), /your own application/);
    as("usr_buyer_1"); await db.demoTopUp(20_000_000, "NGN");
    const r = await db.createSourcingRequest(phone);
    as("usr_sourcer_1"); expect((await db.listSourcingRequests()).offeredToMe).not.toContain(r.requestId);
    as("usr_sourcer_3"); expect((await db.listSourcingRequests()).offeredToMe.length + (await db.listSourcingRequests()).requests.length).toBeGreaterThan(0);  // another Sourcer still gets it
    as("usr_buyer_2"); await db.reviewSourcer("usr_sourcer_1", "reinstate", "");
    as("usr_sourcer_1"); expect((await db.getMySourcerProfile())!.verification).toBe("verified");
  });
});

describe("admin-published config", () => {
  it("Sourcer weights: validated, versioned, and they drive the offer timeout", async () => {
    as("usr_buyer_1");
    await rejects(db.publishSourcerWeights({ ...DEFAULT_SOURCER_WEIGHTS, rating: -3 }, "oops"), /rating/);
    await rejects(db.publishSourcerWeights(DEFAULT_SOURCER_WEIGHTS, " "), /note/);
    await db.publishSourcerWeights({ ...DEFAULT_SOURCER_WEIGHTS, offerTimeoutMinutes: 3 }, "Faster responses in peak season");
    expect((await db.getActiveSourcerWeights()).offerTimeoutMinutes).toBe(3);
    expect((await db.getDemoConfig()).sourcerWeights.filter((w) => w.isActive)).toHaveLength(1);   // exactly one active; history kept
    expect((await db.getDemoConfig()).sourcerWeights.length).toBe(2);
    await db.demoTopUp(20_000_000, "NGN");
    const r = await db.createSourcingRequest(phone);
    const offeredTo = ["usr_sourcer_1", "usr_sourcer_3"].find(() => true)!; void offeredTo;
    let minutes: number | null = null;
    for (const id of ["usr_sourcer_1", "usr_sourcer_3"]) { as(id); const d = await db.getSourcingDetail(r.requestId); if (d?.myOffer?.status === "offered") minutes = Math.round((new Date(d.myOffer.expiresAt!).getTime() - Date.now()) / 60000); }
    expect(minutes).not.toBeNull(); expect(minutes!).toBeLessThanOrEqual(3); expect(minutes!).toBeGreaterThanOrEqual(2);
  });
  it("category forms: an admin can add a category and the request form is enforced from it", async () => {
    as("usr_buyer_1");
    const furniture = { id: "furniture", label: "Furniture", allowCustomAttributes: true, fields: [{ key: "material", label: "Material", type: "select" as const, required: true, options: ["wood", "metal"] }] };
    await rejects(db.publishCategorySchema({ ...furniture, id: "Bad Id" }, "x"), /category id/);
    await rejects(db.publishCategorySchema(furniture, ""), /note/);
    await db.publishCategorySchema(furniture, "New category for market furniture");
    expect((await db.getActiveCategorySchemas()).map((c) => c.id)).toContain("furniture");
    await rejects(db.createSourcingRequest({ ...phone, category: "furniture", productType: "Chair", attributes: {} }), /Material is required/);
    const ok = await db.createSourcingRequest({ ...phone, category: "furniture", productType: "Chair", attributes: { material: "wood" } });
    expect(ok.requestId).toBeDefined();
    // Editing a field publishes a NEW version; the old one stays in history, exactly one is active.
    await db.publishCategorySchema({ ...furniture, fields: [{ ...furniture.fields[0]!, required: false }] }, "Material is optional now");
    const cfg = await db.getDemoConfig(); expect(cfg.categories.filter((c) => c.categoryId === "furniture")).toHaveLength(2); expect(cfg.categories.filter((c) => c.categoryId === "furniture" && c.isActive)).toHaveLength(1);
  });
});

describe("audit trail", () => {
  it("records ops decisions and config changes, newest first, filterable", async () => {
    as("usr_buyer_1");
    const all = await db.listAudit();
    const actions = all.map((a) => a.action);
    for (const a of ["SOURCER_REJECTED", "SOURCER_APPROVED", "SOURCER_SUSPENDED", "SOURCER_REINSTATED", "SOURCER_WEIGHTS_PUBLISHED", "CATEGORY_SCHEMA_PUBLISHED", "SOURCER_SUBMITTED"]) expect(actions).toContain(a);
    expect(all[0]!.actorName).toBe("Chidinma Foods Ltd");
    expect((await db.listAudit({ entityType: "sourcer" })).every((a) => a.entityType === "sourcer")).toBe(true);
    expect((await db.listAudit({ query: "no-shows" })).length).toBe(1);
    expect(new Date(all[0]!.at).getTime()).toBeGreaterThanOrEqual(new Date(all[all.length - 1]!.at).getTime());
  });
});
