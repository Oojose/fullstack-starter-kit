import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_TIER_RULES, effectiveDailyLimit, parseTierRules, tierFor, tierHint, type TierFacts } from "../shared/withdrawalTiers";

const facts = (o: Partial<TierFacts> = {}): TierFacts => ({ accountAgeDays: 0, distinctTrades: 0, enhancedVerified: false, ...o });

describe("which level an account is on", () => {
  it("a brand-new verified account is Starter with the smallest limit", () => {
    const t = tierFor(facts());
    expect(t.tier).toBe("starter");
    expect(t.dailyLimitMinor).toBe(DEFAULT_TIER_RULES.limitsMinor.starter);
  });
  it("age alone is not enough, and neither is history alone", () => {
    expect(tierFor(facts({ accountAgeDays: 90, distinctTrades: 1 })).tier).toBe("starter");
    expect(tierFor(facts({ accountAgeDays: 3, distinctTrades: 10 })).tier).toBe("starter");
  });
  it("old enough with enough different people is Standard", () => {
    const t = tierFor(facts({ accountAgeDays: 14, distinctTrades: 2 }));
    expect(t.tier).toBe("standard");
    expect(t.dailyLimitMinor).toBe(DEFAULT_TIER_RULES.limitsMinor.standard);
  });
  it("enhanced verification is Enhanced whatever the history", () => {
    const t = tierFor(facts({ enhancedVerified: true }));
    expect(t.tier).toBe("enhanced");
    expect(t.next).toBeNull();
  });
});

describe("telling the person how to move up", () => {
  it("says exactly what is missing, with the right singular and plural", () => {
    expect(tierFor(facts({ accountAgeDays: 13.2, distinctTrades: 1 })).next?.needs).toEqual(["1 more day with TES", "1 more completed trade with different people"]);
    expect(tierFor(facts({ accountAgeDays: 2, distinctTrades: 0 })).next?.needs).toEqual(["12 more days with TES", "2 more completed trades with different people"]);
  });
  it("only names what is still missing", () => {
    expect(tierFor(facts({ accountAgeDays: 30, distinctTrades: 0 })).next?.needs).toEqual(["2 more completed trades with different people"]);
  });
  it("Standard points at enhanced verification", () => expect(tierFor(facts({ accountAgeDays: 20, distinctTrades: 5 })).next?.needs).toEqual(["Complete business or AML verification"]));
  it("the hint is one plain sentence pair", () => {
    expect(tierHint(tierFor(facts()))).toBe("Your withdrawal level is Starter. To raise it: 14 more days with TES and 2 more completed trades with different people.");
    expect(tierHint(tierFor(facts({ enhancedVerified: true })))).toBe("Your withdrawal level is Enhanced.");
  });
});

describe("limits", () => {
  it("the platform ceiling always wins", () => {
    expect(effectiveDailyLimit(100_000_000, tierFor(facts({ enhancedVerified: true })))).toBe(100_000_000);
    expect(effectiveDailyLimit(900_000_000, tierFor(facts()))).toBe(DEFAULT_TIER_RULES.limitsMinor.starter);
  });
  const env = (o: Record<string, string>) => (k: string) => o[k];
  it("uses defaults when unset or nonsense", () => {
    expect(parseTierRules(env({}))).toEqual(DEFAULT_TIER_RULES);
    expect(parseTierRules(env({ WITHDRAWAL_LIMIT_STARTER_MINOR: "x", WITHDRAWAL_STANDARD_MIN_DAYS: "-1" }))).toEqual(DEFAULT_TIER_RULES);
  });
  it("a higher level is never set below the one under it", () => {
    const r = parseTierRules(env({ WITHDRAWAL_LIMIT_STARTER_MINOR: "900", WITHDRAWAL_LIMIT_STANDARD_MINOR: "100", WITHDRAWAL_LIMIT_ENHANCED_MINOR: "50" }));
    expect(r.limitsMinor).toEqual({ starter: 900, standard: 900, enhanced: 900 });
  });
  it("the default ladder only goes up", () => {
    const l = DEFAULT_TIER_RULES.limitsMinor;
    expect(l.starter < l.standard && l.standard < l.enhanced).toBe(true);
    expect(l.enhanced).toBe(500_000_000);     // equals the existing platform-wide default, so enhanced users see no change
  });
});

describe("wired into the withdrawal", () => {
  const fn = readFileSync("supabase/functions/request-withdrawal/index.ts", "utf8");
  it("keeps the read-only withdrawal level endpoint on the shared calculation", () => {
    const endpoint = readFileSync("supabase/functions/my-withdrawal-level/index.ts", "utf8");
    expect(endpoint).toContain("loadWithdrawalLevel(");
    const helper = readFileSync("supabase/functions/_shared/withdrawalLevel.ts", "utf8");
    expect(helper).toContain("withdrawal_tier_facts");
    expect(helper).toContain("effectiveDailyLimit(");
  });
  it("the facts function is for the server and for the person's own view only", () => {
    const sql = readFileSync("supabase/migrations/20261106160000_withdrawal_tier_facts.sql", "utf8");
    expect(sql).toMatch(/revoke all on function withdrawal_tier_facts\(uuid, bigint\) from public, anon, authenticated;\s*grant execute on function withdrawal_tier_facts\(uuid, bigint\) to service_role/);
    expect(sql).toMatch(/function my_withdrawal_tier_facts\(\)[\s\S]*auth\.uid\(\)/);
  });
});

describe("the screen and the withdrawal share one calculation", () => {
  it("keeps server-side tier calculations while removing customer withdrawal controls", () => {
    const helper = readFileSync("supabase/functions/_shared/withdrawalLevel.ts", "utf8");
    expect(helper).toContain("export async function loadWithdrawalLevel");
    expect(readFileSync("supabase/functions/my-withdrawal-level/index.ts", "utf8")).toContain("loadWithdrawalLevel(");
    const retired = readFileSync("supabase/functions/request-withdrawal/index.ts", "utf8");
    expect(retired).toContain("status: 410");
    expect(retired).not.toContain("loadWithdrawalLevel(");
    const wallet = readFileSync("src/features/wallet/pages.tsx", "utf8");
    expect(wallet).toContain("Previous NGN balance (read-only)");
    expect(wallet).not.toContain("<WithdrawalLevelCard />");
    expect(wallet).not.toContain("<WithdrawForm");
  });
  it("an unreadable fact means the strictest level", () => {
    const helper = readFileSync("supabase/functions/_shared/withdrawalLevel.ts", "utf8");
    expect(helper).toMatch(/Number\(tf\?\.account_age_days \?\? 0\), distinctTrades: Number\(tf\?\.distinct_trades \?\? 0\), enhancedVerified: tf\?\.enhanced_verified === true/);
  });
});
