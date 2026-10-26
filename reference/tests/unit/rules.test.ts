import { describe, expect, test } from "bun:test";
import { canTransition, nextStatuses, proposalOutcome, splitMinor, stageOf } from "../../src/lib/rules/disputeMachine";
import { juryResult, jurorIneligibility } from "../../src/lib/rules/jury";
import { convert } from "../../src/lib/rules/fx";
import { addressProblems, normalizePhone } from "../../src/lib/rules/countries";
import { distanceM, judgePoint, offRouteM, pointToSegmentM, shouldAlert } from "../../src/lib/rules/routeDeviation";
import { capability, containsRawIdentifiers, expiryState } from "../../src/lib/rules/verificationPolicy";

describe("dispute workflow", () => {
  test("only listed transitions are allowed", () => {
    expect(canTransition("opened", "investigating")).toBe(true);
    expect(canTransition("opened", "resolved")).toBe(false);
    expect(canTransition("proposal_out", "executing")).toBe(false);
    expect(canTransition("resolved", "investigating")).toBe(false);
  });
  test("nothing leaves a closed case", () => expect(nextStatuses("closed")).toEqual([]));
  test("stages group statuses", () => { expect(stageOf("jury_voting")).toBe("escalated"); expect(stageOf("withdrawn")).toBe("done"); });
  test("silence is never consent", () => expect(proposalOutcome(["a", "b"], 1, [{ userId: "a", decision: "accept", proposalVersion: 1 }])).toBe("waiting"));
  test("every required party must accept the same version", () => {
    expect(proposalOutcome(["a", "b"], 2, [{ userId: "a", decision: "accept", proposalVersion: 1 }, { userId: "b", decision: "accept", proposalVersion: 2 }])).toBe("waiting");
    expect(proposalOutcome(["a", "b"], 2, [{ userId: "a", decision: "accept", proposalVersion: 2 }, { userId: "b", decision: "accept", proposalVersion: 2 }])).toBe("accepted");
  });
  test("one rejection rejects", () => expect(proposalOutcome(["a", "b"], 1, [{ userId: "a", decision: "accept", proposalVersion: 1 }, { userId: "b", decision: "reject", proposalVersion: 1 }])).toBe("rejected"));
  test("a split conserves the total", () => {
    for (const total of [1, 99, 100001, 2_000_000]) for (const bps of [0, 1, 3333, 5000, 9999, 10000]) { const s = splitMinor(total, bps); expect(s.sellerMinor + s.buyerMinor).toBe(total); }
    expect(splitMinor(100, 5000)).toEqual({ sellerMinor: 50, buyerMinor: 50 });
    expect(() => splitMinor(100, 10001)).toThrow();
  });
});

describe("jury", () => {
  const p = { quorum: 3, thresholdBps: 5001 };
  test("needs quorum", () => expect(juryResult({ counts: { A: 2, B: 0 }, abstain: 0 }, p)).toEqual({ kind: "inconclusive", reason: "no_quorum" }));
  test("a tie is inconclusive, never a coin flip", () => expect(juryResult({ counts: { A: 2, B: 2 }, abstain: 0 }, p)).toEqual({ kind: "inconclusive", reason: "tie" }));
  test("abstentions count to quorum but not to the threshold", () => expect(juryResult({ counts: { A: 2, B: 1 }, abstain: 2 }, p)).toEqual({ kind: "decided", optionId: "A" }));
  test("below threshold", () => expect(juryResult({ counts: { A: 2, B: 1, C: 1 }, abstain: 0 }, { quorum: 3, thresholdBps: 6000 })).toEqual({ kind: "inconclusive", reason: "below_threshold" }));
  test("all abstain", () => expect(juryResult({ counts: { A: 0, B: 0 }, abstain: 5 }, p)).toEqual({ kind: "inconclusive", reason: "no_votes" }));
  const ok = { isParty: false, isStaff: false, accountAgeDays: 400, optedIn: true, settledOrders: 5, sharesPhoneWithParty: false, activeCases: 0, verified: true };
  const pol = { minAccountAgeDays: 90, minSettledOrders: 3, maxActiveCases: 2 };
  test("eligible has no reasons", () => expect(jurorIneligibility(ok, pol)).toEqual([]));
  test("conflicts and anti-Sybil reasons", () => {
    expect(jurorIneligibility({ ...ok, isParty: true, sharesPhoneWithParty: true, accountAgeDays: 5 }, pol).sort()).toEqual(["account_too_new", "linked_to_party", "party_to_dispute"]);
  });
});

describe("fx", () => {
  test("matches the database's exact arithmetic", () => {
    // $123.45 at 1500.5 NGN, 1% fee: same case as supabase/tests/database/12_countries_and_verification.test.sql
    expect(convert({ baseMinor: 12345n, baseMinorUnits: 2, quoteMinorUnits: 2, rate: "1500.5", feeBps: 100 })).toEqual({ grossMinor: 18523673n, feeMinor: 185237n, netMinor: 18338436n });
  });
  test("no float drift on awkward rates", () => expect(convert({ baseMinor: 10n, baseMinorUnits: 2, quoteMinorUnits: 2, rate: "0.1", feeBps: 0 }).grossMinor).toBe(1n));
  test("different minor units", () => expect(convert({ baseMinor: 100000n, baseMinorUnits: 0, quoteMinorUnits: 2, rate: "0.01", feeBps: 0 }).grossMinor).toBe(100000n));
  test("rejects bad input", () => { expect(() => convert({ baseMinor: 0n, baseMinorUnits: 2, quoteMinorUnits: 2, rate: "1", feeBps: 0 })).toThrow(); expect(() => convert({ baseMinor: 1n, baseMinorUnits: 2, quoteMinorUnits: 2, rate: "-1", feeBps: 0 })).toThrow(); expect(() => convert({ baseMinor: 1n, baseMinorUnits: 2, quoteMinorUnits: 2, rate: "1e3", feeBps: 0 })).toThrow(); });
});

describe("countries", () => {
  test("Nigerian numbers in several formats", () => { for (const n of ["0803 123 4567", "+234 803 123 4567", "8031234567", "2348031234567".replace(/^/, "+")]) expect(normalizePhone("NG", n)).toBe("+2348031234567"); });
  test("rejects wrong country code and junk", () => { expect(normalizePhone("NG", "+44 7911 123456")).toBeNull(); expect(normalizePhone("NG", "abc")).toBeNull(); expect(normalizePhone("XX", "123")).toBeNull(); });
  test("address rules follow the country", () => { expect(addressProblems("NG", { line1: "1 Ade St", city: "Ikeja" })).toEqual(["state is required"]); expect(addressProblems("GB", { line1: "1 High St", city: "Leeds", postal: "XX" })).toEqual(["postal code is not valid"]); expect(addressProblems("ZZ", {})).toEqual(["This country is not available yet."]); });
});

describe("route deviation", () => {
  const a = { lat: 6.5, lng: 3.3 }, b = { lat: 6.5, lng: 3.4 };
  test("distances agree with the database test", () => { expect(Math.abs(distanceM(a, b) - 11050)).toBeLessThan(100); expect(Math.abs(pointToSegmentM({ lat: 6.51, lng: 3.35 }, a, b) - 1105)).toBeLessThan(30); });
  test("beyond the ends measures to the nearest end", () => expect(pointToSegmentM({ lat: 6.5, lng: 3.2 }, a, b)).toBeGreaterThan(10_000));
  test("no route data never alerts", () => { expect(offRouteM({ lat: 1, lng: 1 }, null)).toBeNull(); expect(shouldAlert([null, null], 1500, 2)).toBe(false); });
  test("one stray point is noise", () => { expect(shouldAlert([100, 3000], 1500, 2)).toBe(false); expect(shouldAlert([100, 3000, 3300], 1500, 2)).toBe(true); });
  test("point acceptance rules", () => {
    const now = 1_000_000_000_000; const base = { lat: 6.5, lng: 3.3, accuracyM: 20, recordedAt: now, now, lastPointAt: null, maxAccuracyM: 200, minIntervalS: 10 };
    expect(judgePoint(base)).toBe("accept");
    expect(judgePoint({ ...base, lat: 99 })).toBe("invalid");
    expect(judgePoint({ ...base, recordedAt: now + 5 * 60_000 })).toBe("reject_time");
    expect(judgePoint({ ...base, accuracyM: 900 })).toBe("reject_inaccurate");
    expect(judgePoint({ ...base, accuracyM: null })).toBe("reject_inaccurate");
    expect(judgePoint({ ...base, lastPointAt: now - 2000 })).toBe("rate_limited");
  });
});

describe("verification policy", () => {
  const req = { withdraw: ["identity", "payout"], receive_assignments: ["identity", "role_credential"] } as const;
  const now = new Date("2026-06-01");
  test("missing checks are named", () => expect(capability(req as never, [{ type: "identity", status: "passed" }], "withdraw", now)).toEqual({ allowed: false, missing: ["payout"] }));
  test("an expired check does not count", () => expect(capability(req as never, [{ type: "identity", status: "passed", expiresAt: "2026-05-01" }, { type: "role_credential", status: "passed" }], "receive_assignments", now).allowed).toBe(false));
  test("unconfigured money-out stays locked, other capabilities are open", () => { expect(capability({}, [], "withdraw", now).allowed).toBe(false); expect(capability({}, [], "high_value_transactions", now).allowed).toBe(true); });
  test("expiry states", () => { expect(expiryState("2026-05-01", now)).toBe("expired"); expect(expiryState("2026-06-15", now)).toBe("soon"); expect(expiryState("2027-01-01", now)).toBe("ok"); expect(expiryState(null, now)).toBe("none"); });
  test("raw identifiers are detected", () => { expect(containsRawIdentifiers({ BVN: "1" })).toBe(true); expect(containsRawIdentifiers({ match: "high" })).toBe(false); });
});
