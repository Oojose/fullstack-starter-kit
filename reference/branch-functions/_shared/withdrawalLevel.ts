import { parseLimits, type SafeguardLimits } from "./withdrawalSafeguards.ts";
import { MIN_TRADE_MINOR, effectiveDailyLimit, parseTierRules, tierFor, type TierResult } from "./withdrawalTiers.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export interface WithdrawalLevel {
  tier: TierResult;
  /** The safeguard limits to enforce: the platform's, with the daily limit lowered to this account's level. */
  limits: SafeguardLimits;
  sentLast24hMinor: number;
  remainingMinor: number;
}

/**
 * One place that works out where an account stands today: its level, the daily limit that follows from it, and what is left to withdraw in the rolling 24 hours.
 * Used by the withdrawal itself and by the "my level" screen, so the screen can never show a different answer from the one the withdrawal enforces.
 * If the facts cannot be read, the account is treated as the strictest level.
 */
export async function loadWithdrawalLevel(db: Db, userId: string, currency: string, get: (k: string) => string | undefined = (k) => Deno.env.get(k), nowMs = Date.now()): Promise<WithdrawalLevel> {
  const { data: tf } = await db.rpc("withdrawal_tier_facts", { p_user: userId, p_min_trade_minor: MIN_TRADE_MINOR });
  const tier = tierFor({ accountAgeDays: Number(tf?.account_age_days ?? 0), distinctTrades: Number(tf?.distinct_trades ?? 0), enhancedVerified: tf?.enhanced_verified === true }, parseTierRules(get));
  const platform = parseLimits(get);
  const limits = { ...platform, dailyLimitMinor: effectiveDailyLimit(platform.dailyLimitMinor, tier) };
  const since = new Date(nowMs - 86_400_000).toISOString();
  const { data: recent } = await db.from("withdrawal_requests").select("amount_minor").eq("user_id", userId).eq("currency", currency).gte("requested_at", since).in("status", ["requested", "processing", "completed"]);
  const sentLast24hMinor = (recent ?? []).reduce((sum: number, r: { amount_minor: number | string }) => sum + Number(r.amount_minor), 0);
  return { tier, limits, sentLast24hMinor, remainingMinor: Math.max(0, limits.dailyLimitMinor - sentLast24hMinor) };
}
