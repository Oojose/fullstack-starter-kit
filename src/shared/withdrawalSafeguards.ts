/**
 * Withdrawal safeguards that sit on top of the balance and name checks:
 *   - a cooling-off period after a payout account is added or its details change (a thief who gets into an account cannot cash out at once);
 *   - a rolling 24-hour limit on money sent out.
 * Pure: the caller passes the times and totals. Money is in minor units (kobo).
 */
export const DEFAULT_COOLING_OFF_HOURS = 24;
export const DEFAULT_DAILY_LIMIT_MINOR = 500_000_000;   // ₦5,000,000 per rolling 24 hours; raise per deployment with WITHDRAWAL_DAILY_LIMIT_MINOR

export interface SafeguardLimits { coolingOffHours: number; dailyLimitMinor: number }
export type SafeguardRefusal =
  | { code: "cooling_off"; message: string; retryAt: string }
  | { code: "daily_limit"; message: string; remainingMinor: number };

const HOUR_MS = 3_600_000;

/** Read the limits from settings; anything missing or not a sensible number falls back to the default. */
export function parseLimits(get: (k: string) => string | undefined): SafeguardLimits {
  const num = (v: string | undefined, fallback: number, min: number) => { const n = Number(v); return v !== undefined && v !== "" && Number.isFinite(n) && n >= min ? n : fallback; };
  return {
    coolingOffHours: num(get("WITHDRAWAL_COOLING_OFF_HOURS"), DEFAULT_COOLING_OFF_HOURS, 0),
    dailyLimitMinor: Math.floor(num(get("WITHDRAWAL_DAILY_LIMIT_MINOR"), DEFAULT_DAILY_LIMIT_MINOR, 1)),
  };
}

export function checkSafeguards(i: {
  amountMinor: number; nowMs: number; detailsChangedAtMs: number; sentLast24hMinor: number; limits: SafeguardLimits;
}): SafeguardRefusal | null {
  const opensAt = i.detailsChangedAtMs + i.limits.coolingOffHours * HOUR_MS;
  if (i.nowMs < opensAt) {
    return { code: "cooling_off", retryAt: new Date(opensAt).toISOString(), message: `For your safety, withdrawals to a new or changed bank account open ${i.limits.coolingOffHours} hours after the change. You can withdraw to this account after ${new Date(opensAt).toUTCString().replace(" GMT", " UTC")}.` };
  }
  const remaining = Math.max(0, i.limits.dailyLimitMinor - i.sentLast24hMinor);
  if (i.amountMinor > remaining) {
    return { code: "daily_limit", remainingMinor: remaining, message: remaining > 0 ? `This is over your 24-hour withdrawal limit. You can withdraw up to ${(remaining / 100).toLocaleString("en-NG")} more in the next 24 hours.` : "You have reached your 24-hour withdrawal limit. Try again later, or contact support if you need a higher limit." };
  }
  return null;
}
