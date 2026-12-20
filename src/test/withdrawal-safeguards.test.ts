import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { checkSafeguards, parseLimits, DEFAULT_COOLING_OFF_HOURS, DEFAULT_DAILY_LIMIT_MINOR } from "../shared/withdrawalSafeguards";

const H = 3_600_000, NOW = Date.UTC(2026, 10, 5, 12);
const limits = { coolingOffHours: 24, dailyLimitMinor: 1_000_000 };
const base = { amountMinor: 100_000, nowMs: NOW, detailsChangedAtMs: NOW - 48 * H, sentLast24hMinor: 0, limits };

describe("checkSafeguards", () => {
  it("allows an old account within the limit", () => expect(checkSafeguards(base)).toBeNull());
  it("refuses inside the cooling-off period and says when it opens", () => {
    const r = checkSafeguards({ ...base, detailsChangedAtMs: NOW - 2 * H });
    expect(r?.code).toBe("cooling_off");
    expect(r && "retryAt" in r && r.retryAt).toBe(new Date(NOW + 22 * H).toISOString());
  });
  it("opens exactly at the end of the cooling-off period", () => {
    expect(checkSafeguards({ ...base, detailsChangedAtMs: NOW - 24 * H })).toBeNull();
    expect(checkSafeguards({ ...base, detailsChangedAtMs: NOW - 24 * H + 1 })?.code).toBe("cooling_off");
  });
  it("cooling-off can be switched off with 0 hours", () => expect(checkSafeguards({ ...base, detailsChangedAtMs: NOW, limits: { ...limits, coolingOffHours: 0 } })).toBeNull());
  it("refuses over the daily limit and reports what is left", () => {
    const r = checkSafeguards({ ...base, sentLast24hMinor: 950_000 });
    expect(r?.code).toBe("daily_limit");
    expect(r && "remainingMinor" in r && r.remainingMinor).toBe(50_000);
  });
  it("allows exactly the remaining amount", () => expect(checkSafeguards({ ...base, amountMinor: 50_000, sentLast24hMinor: 950_000 })).toBeNull());
  it("refuses everything once the limit is used up", () => expect(checkSafeguards({ ...base, sentLast24hMinor: 1_000_000 })?.code).toBe("daily_limit"));
  it("cooling-off is reported before the daily limit", () => expect(checkSafeguards({ ...base, detailsChangedAtMs: NOW, sentLast24hMinor: 2_000_000 })?.code).toBe("cooling_off"));
});

describe("parseLimits", () => {
  it("uses defaults when nothing is set", () => expect(parseLimits(() => undefined)).toEqual({ coolingOffHours: DEFAULT_COOLING_OFF_HOURS, dailyLimitMinor: DEFAULT_DAILY_LIMIT_MINOR }));
  it("reads valid settings", () => expect(parseLimits((k) => ({ WITHDRAWAL_COOLING_OFF_HOURS: "0", WITHDRAWAL_DAILY_LIMIT_MINOR: "250000000" } as Record<string, string>)[k])).toEqual({ coolingOffHours: 0, dailyLimitMinor: 250_000_000 }));
  it("ignores nonsense and negatives", () => expect(parseLimits((k) => ({ WITHDRAWAL_COOLING_OFF_HOURS: "-3", WITHDRAWAL_DAILY_LIMIT_MINOR: "abc" } as Record<string, string>)[k])).toEqual({ coolingOffHours: 24, dailyLimitMinor: DEFAULT_DAILY_LIMIT_MINOR }));
});

describe("wiring", () => {
  const fn = readFileSync("supabase/functions/request-withdrawal/index.ts", "utf8");
  it("the legacy withdrawal route is a fail-closed retirement response", () => {
    expect(fn).toContain("LEGACY_WITHDRAWAL_RETIRED");
    expect(fn).toContain("status: 410");
    expect(fn).not.toContain("withdrawal_requests");
    expect(fn).not.toContain("ledger_post");
    expect(fn).not.toContain("initiateTransfer");
  });
  const sql = readFileSync("supabase/migrations/20261113175732_withdrawal_safeguards.sql", "utf8");
  it("does not start a cooling-off period for existing accounts", () => expect(sql).toMatch(/set details_changed_at = created_at/));
  it("keeps the rule that owners cannot verify their own account", () => expect(sql).toContain("Only TES operations can verify a payout account."));
});
