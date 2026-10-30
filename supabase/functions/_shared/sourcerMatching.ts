import { coversRequest } from "./catalog.ts";
/**
 * Sourcer matching + dispatch scoring (spec §20, §23, §34). Pure.
 *  1. HARD filters decide who may be offered the request at all (category, market/area, availability, verification).
 *  2. A configurable weighted score ranks the eligible ones. Weights live in the database, never in app code.
 *  3. A neutral prior keeps new Sourcers from being scored as perfect or terrible; the failure penalty decays,
 *     so the algorithm is never permanently punitive (spec §23).
 */
export interface MarketRef { id: string; name: string; aliases?: string[]; country: string; state: string; lga: string; city: string; lat: number | null; lng: number | null }
export interface SourcerServiceArea { marketId: string | null; country: string; state: string; lga: string | null; city: string | null; radiusKm: number | null }
export interface SourcerStats { offered: number; accepted: number; rejected: number; expired: number; cancelledAfterAccept: number; completed: number; failed: number; disputes: number; avgResponseMinutes: number | null; rating: number | null; activeJobs: number; lastFailureAt: string | null }
export interface SourcerCandidate {
  id: string; name: string; verificationStatus: "unverified" | "pending" | "verified" | "rejected" | "suspended"; categories: string[]; offerings?: string[]; areas: SourcerServiceArea[];
  languages: string[]; handling: string[]; isAvailable: boolean; stats: SourcerStats;
}
export interface SourcingRequestFacts { category: string; productText?: string; market: MarketRef | null; country: string; state: string | null; lga: string | null; city: string | null; languages: string[]; handling: string[]; requireVerified: boolean }

export interface SourcerWeights {
  availability: number; marketMatch: number; categoryMatch: number; proximity: number; acceptance: number; completion: number;
  rating: number; responseTime: number; languageMatch: number; verification: number; disputePenalty: number; workloadPenalty: number; recentFailurePenalty: number;
  proximityScaleKm: number; maxWorkload: number; offerTimeoutMinutes: number;
}
export const DEFAULT_SOURCER_WEIGHTS: SourcerWeights = {
  availability: 10, marketMatch: 25, categoryMatch: 15, proximity: 10, acceptance: 10, completion: 15, rating: 8, responseTime: 5, languageMatch: 4, verification: 6,
  disputePenalty: 12, workloadPenalty: 3, recentFailurePenalty: 8, proximityScaleKm: 25, maxWorkload: 5, offerTimeoutMinutes: 20,
};

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180, dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Where does this Sourcer serve the request's market? Returns the best (most specific) match. */
export function serviceCoverage(c: SourcerCandidate, r: SourcingRequestFacts): { level: "market" | "area" | "radius" | "none"; distanceKm: number | null } {
  let best: { level: "market" | "area" | "radius" | "none"; distanceKm: number | null } = { level: "none", distanceKm: null };
  const rank = { market: 3, area: 2, radius: 1, none: 0 } as const;
  for (const a of c.areas) {
    if (a.country !== r.country) continue;
    let level: "market" | "area" | "radius" | "none" = "none";
    if (r.market && a.marketId === r.market.id) level = "market";
    else if (r.state && a.state === r.state && (!r.lga || !a.lga || a.lga === r.lga) && (!a.city || !r.city || a.city === r.city) && a.marketId === null) level = "area";
    let distanceKm: number | null = null;
    if (level === "none" && a.radiusKm != null && r.market?.lat != null && r.market?.lng != null) {
      // radius coverage is measured from the Sourcer's registered market, if we know where it is — see sourcerMarketCoords
      const m = sourcerMarketCoords.get(a.marketId ?? "");
      if (m) { distanceKm = haversineKm(m.lat, m.lng, r.market.lat, r.market.lng); if (distanceKm <= a.radiusKm) level = "radius"; }
    }
    if (rank[level] > rank[best.level]) best = { level, distanceKm };
  }
  return best;
}
/** Filled from the markets table by the caller so radius coverage can be measured. */
export const sourcerMarketCoords = new Map<string, { lat: number; lng: number }>();

export function isEligible(c: SourcerCandidate, r: SourcingRequestFacts): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!c.isAvailable) reasons.push("not available");
  if (!coversRequest(c.categories, c.offerings ?? [], r.category, r.productText ?? "").covers) reasons.push("does not cover this category");
  if (serviceCoverage(c, r).level === "none") reasons.push("does not serve this market");
  if (c.verificationStatus === "rejected" || c.verificationStatus === "suspended") reasons.push(`verification ${c.verificationStatus}`);
  if (r.requireVerified && c.verificationStatus !== "verified") reasons.push("not verified");
  if (r.handling.some((h) => !c.handling.includes(h))) reasons.push("cannot meet the handling requirements");
  return { eligible: reasons.length === 0, reasons };
}

const rate = (n: number, d: number) => (d === 0 ? 0.5 : n / d);

export function scoreSourcer(c: SourcerCandidate, r: SourcingRequestFacts, w: SourcerWeights, now: Date = new Date()): { score: number; breakdown: Record<string, number> } {
  const cov = serviceCoverage(c, r), s = c.stats;
  const failHours = s.lastFailureAt ? (now.getTime() - new Date(s.lastFailureAt).getTime()) / 3_600_000 : Infinity;
  const failFactor = failHours < 72 ? 1 - failHours / 72 : 0;
  const proximity = cov.level === "market" ? 1 : cov.distanceKm != null ? Math.max(0, 1 - cov.distanceKm / w.proximityScaleKm) : cov.level === "area" ? 0.5 : 0;
  const response = s.avgResponseMinutes == null ? 0.5 : Math.max(0, 1 - s.avgResponseMinutes / 60);
  const lang = r.languages.length === 0 ? 1 : r.languages.filter((l) => c.languages.includes(l)).length / r.languages.length;
  const b = {
    availability: (c.isAvailable ? 1 : 0) * w.availability,
    marketMatch: (cov.level === "market" ? 1 : cov.level === "area" ? 0.6 : cov.level === "radius" ? 0.4 : 0) * w.marketMatch,
    categoryMatch: coversRequest(c.categories, c.offerings ?? [], r.category, r.productText ?? "").strength * w.categoryMatch,
    proximity: proximity * w.proximity,
    acceptance: rate(s.accepted, s.offered) * w.acceptance,
    completion: rate(s.completed, s.completed + s.failed + s.cancelledAfterAccept) * w.completion,
    rating: ((s.rating ?? 2.5) / 5) * w.rating,
    responseTime: response * w.responseTime,
    languageMatch: lang * w.languageMatch,
    verification: (c.verificationStatus === "verified" ? 1 : c.verificationStatus === "pending" ? 0.3 : 0) * w.verification,
    disputePenalty: -rate(s.disputes, Math.max(1, s.completed + s.failed)) * (s.completed + s.failed === 0 ? 0 : 1) * w.disputePenalty,
    workloadPenalty: -Math.min(s.activeJobs, w.maxWorkload) * w.workloadPenalty,
    recentFailurePenalty: -failFactor * w.recentFailurePenalty,
  };
  const score = Math.round(Object.values(b).reduce((a, v) => a + v, 0) * 1000) / 1000;
  return { score, breakdown: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Math.round(v * 1000) / 1000])) };
}

export interface RankedSourcer { candidate: SourcerCandidate; score: number; rank: number; breakdown: Record<string, number> }
/** Eligible candidates, best first; ties broken by id so ranking is deterministic and explainable. */
export function rankSourcers(cands: SourcerCandidate[], r: SourcingRequestFacts, w: SourcerWeights = DEFAULT_SOURCER_WEIGHTS, now?: Date): RankedSourcer[] {
  return cands.filter((c) => isEligible(c, r).eligible)
    .map((c) => ({ candidate: c, ...scoreSourcer(c, r, w, now) }))
    .sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))
    .map((x, i) => ({ ...x, rank: i + 1 }));
}

// ---- Market resolution (spec §34): resolve where possible, ask when ambiguous, never guess ----
const nz = (s: string) => s.toLowerCase().replace(/\bmarket\b/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
export type MarketResolution = { status: "exact"; market: MarketRef } | { status: "ambiguous"; matches: MarketRef[] } | { status: "none" };
export function resolveMarket(query: string, markets: MarketRef[], hint?: { state?: string | null; city?: string | null }): MarketResolution {
  const q = nz(query); if (!q) return { status: "none" };
  const scoped = markets.filter((m) => (!hint?.state || m.state === hint.state) && (!hint?.city || m.city === hint.city));
  const pool = scoped.length ? scoped : markets;
  const exact = pool.filter((m) => [m.name, ...(m.aliases ?? [])].some((n) => nz(n) === q));
  if (exact.length === 1) return { status: "exact", market: exact[0]! };
  if (exact.length > 1) return { status: "ambiguous", matches: exact };
  const part = pool.filter((m) => [m.name, ...(m.aliases ?? [])].some((n) => nz(n).includes(q) || q.includes(nz(n))));
  if (part.length === 1) return { status: "ambiguous", matches: part }; // a single fuzzy hit still needs the client's confirmation
  return part.length ? { status: "ambiguous", matches: part } : { status: "none" };
}

/** Approximate seed gazetteer — flagged as approximate in the UI. Production reads the `markets` table. */
export const SEED_MARKETS: MarketRef[] = [
  { id: "mkt_tejuosho", name: "Tejuosho Market", aliases: ["Tejuosho"], country: "NG", state: "Lagos", lga: "Surulere", city: "Yaba", lat: 6.5033, lng: 3.3693 },
  { id: "mkt_computer_village", name: "Computer Village", aliases: ["Ikeja Computer Village"], country: "NG", state: "Lagos", lga: "Ikeja", city: "Ikeja", lat: 6.5967, lng: 3.3421 },
  { id: "mkt_mile12", name: "Mile 12 Market", aliases: ["Mile 12"], country: "NG", state: "Lagos", lga: "Kosofe", city: "Ketu", lat: 6.6136, lng: 3.3979 },
  { id: "mkt_balogun", name: "Balogun Market", aliases: ["Balogun"], country: "NG", state: "Lagos", lga: "Lagos Island", city: "Lagos Island", lat: 6.4549, lng: 3.3879 },
  { id: "mkt_alaba", name: "Alaba International Market", aliases: ["Alaba"], country: "NG", state: "Lagos", lga: "Ojo", city: "Ojo", lat: 6.4636, lng: 3.1951 },
  { id: "mkt_wuse", name: "Wuse Market", aliases: ["Wuse"], country: "NG", state: "FCT", lga: "Abuja Municipal", city: "Abuja", lat: 9.0653, lng: 7.4796 },
  { id: "mkt_ariaria", name: "Ariaria International Market", aliases: ["Ariaria"], country: "NG", state: "Abia", lga: "Aba South", city: "Aba", lat: 5.1066, lng: 7.3667 },
  { id: "mkt_onitsha", name: "Onitsha Main Market", aliases: ["Onitsha Market"], country: "NG", state: "Anambra", lga: "Onitsha North", city: "Onitsha", lat: 6.1497, lng: 6.7857 },
  { id: "mkt_makola", name: "Makola Market", aliases: ["Makola"], country: "GH", state: "Greater Accra", lga: "Accra Metropolitan", city: "Accra", lat: 5.5465, lng: -0.2067 },
];

/** §34: the closest known market to a geocoded point, if one is near enough to be "the same area" (default 30 km). */
export function nearestMarket(point: { lat: number; lng: number }, markets: MarketRef[], maxKm = 30): { market: MarketRef; distanceKm: number } | null {
  let best: { market: MarketRef; distanceKm: number } | null = null;
  for (const m of markets) {
    if (m.lat == null || m.lng == null) continue;
    const d = haversineKm(point.lat, point.lng, m.lat, m.lng);
    if (d <= maxKm && (!best || d < best.distanceKm)) best = { market: m, distanceKm: d };
  }
  return best;
}
/** An explicit market always wins. Otherwise a located request is matched to the nearest market, and says so. */
export function resolveRequestMarket(input: { marketId?: string | null; point?: { lat: number; lng: number } | null }, markets: MarketRef[]): { market: MarketRef | null; autoResolved: boolean; distanceKm: number | null } {
  const explicit = input.marketId ? markets.find((m) => m.id === input.marketId) ?? null : null;
  if (explicit) return { market: explicit, autoResolved: false, distanceKm: null };
  if (!input.point) return { market: null, autoResolved: false, distanceKm: null };
  const n = nearestMarket(input.point, markets);
  return n ? { market: n.market, autoResolved: true, distanceKm: Math.round(n.distanceKm * 10) / 10 } : { market: null, autoResolved: false, distanceKm: null };
}
