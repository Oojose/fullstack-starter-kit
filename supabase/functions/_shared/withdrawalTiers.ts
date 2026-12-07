/**
 * Withdrawal levels. A verified payout account is required for every withdrawal. For NGN, identity (and business verification for business cases) is required before the rolling 24-hour total exceeds ₦50,000; the database enforces this threshold and anti-structuring holds. On top of that, how much can
 * leave in 24 hours grows with how well TES knows the account, so a stolen or throwaway account cannot empty a large balance on day one:
 *
 *   starter   verified, but new or with little trading history     smallest daily limit
 *   standard  at least `standardMinDays` old AND `standardMinTrades` settled trades with different people, each at least `minTradeMinor`
 *   enhanced  business or AML-screened verification done          the platform's full daily limit (WITHDRAWAL_DAILY_LIMIT_MINOR)
 *
 * The default numbers are starting points to be set against your payment licence and compliance advice, not regulatory figures.
 * Pure: the caller passes the facts. Money is in minor units (kobo). Covered by withdrawal-tiers.test.ts.
 */
export type WithdrawalTier = "starter" | "standard" | "enhanced";

export interface TierFacts {
  accountAgeDays: number;
  /** Settled trades with distinct other people, each of at least the minimum value (see the database function that counts them). */
  distinctTrades: number;
  /** Business verification or AML screening has been completed. */
  enhancedVerified: boolean;
}
export interface TierRules {
  standardMinDays: number;
  standardMinTrades: number;
  limitsMinor: Record<WithdrawalTier, number>;
}
export const DEFAULT_TIER_RULES: TierRules = {
  standardMinDays: 14,
  standardMinTrades: 2,
  limitsMinor: { starter: 50_000_000, standard: 200_000_000, enhanced: 500_000_000 },   // ₦500,000 / ₦2,000,000 / ₦5,000,000 per rolling 24 hours
};
/** A trade only counts toward the standard level if it is at least this much (₦2,000), so tiny back-and-forth transfers cannot be used to climb. */
export const MIN_TRADE_MINOR = 200_000;

export const TIER_LABEL: Record<WithdrawalTier, string> = { starter: "Starter", standard: "Standard", enhanced: "Enhanced" };

export interface TierResult {
  tier: WithdrawalTier;
  dailyLimitMinor: number;
  /** What would raise the level; null at the top. Plain sentences, safe to show to the person. */
  next: { tier: WithdrawalTier; needs: string[] } | null;
}

export function parseTierRules(get: (k: string) => string | undefined): TierRules {
  const num = (k: string, fallback: number, min: number) => { const v = get(k); const n = Number(v); return v !== undefined && v !== "" && Number.isFinite(n) && n >= min ? Math.floor(n) : fallback; };
  const d = DEFAULT_TIER_RULES;
  const starter = num("WITHDRAWAL_LIMIT_STARTER_MINOR", d.limitsMinor.starter, 1);
  const standard = Math.max(starter, num("WITHDRAWAL_LIMIT_STANDARD_MINOR", d.limitsMinor.standard, 1));   // a higher level can never be lower than the one below
  const enhanced = Math.max(standard, num("WITHDRAWAL_LIMIT_ENHANCED_MINOR", d.limitsMinor.enhanced, 1));
  return { standardMinDays: num("WITHDRAWAL_STANDARD_MIN_DAYS", d.standardMinDays, 0), standardMinTrades: num("WITHDRAWAL_STANDARD_MIN_TRADES", d.standardMinTrades, 0), limitsMinor: { starter, standard, enhanced } };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function tierFor(f: TierFacts, rules: TierRules = DEFAULT_TIER_RULES): TierResult {
  if (f.enhancedVerified) return { tier: "enhanced", dailyLimitMinor: rules.limitsMinor.enhanced, next: null };
  const daysLeft = Math.max(0, Math.ceil(rules.standardMinDays - f.accountAgeDays));
  const tradesLeft = Math.max(0, rules.standardMinTrades - f.distinctTrades);
  const enhancedNeed = ["Complete business or AML verification"];
  if (daysLeft === 0 && tradesLeft === 0) return { tier: "standard", dailyLimitMinor: rules.limitsMinor.standard, next: { tier: "enhanced", needs: enhancedNeed } };
  const needs: string[] = [];
  if (daysLeft > 0) needs.push(`${plural(daysLeft, "more day", "more days")} with TES`);
  if (tradesLeft > 0) needs.push(`${plural(tradesLeft, "more completed trade", "more completed trades")} with different people`);
  return { tier: "starter", dailyLimitMinor: rules.limitsMinor.starter, next: { tier: "standard", needs } };
}

/** The limits the safeguard check should use: the tier's limit, never above the platform-wide ceiling. */
export function effectiveDailyLimit(ceilingMinor: number, tier: TierResult): number {
  return Math.min(ceilingMinor, tier.dailyLimitMinor);
}

/** One sentence to add to a refusal so the person knows why, and how to raise the limit. */
export function tierHint(tier: TierResult): string {
  const base = `Your withdrawal level is ${TIER_LABEL[tier.tier]}.`;
  return tier.next ? `${base} To raise it: ${tier.next.needs.join(" and ")}.` : base;
}
