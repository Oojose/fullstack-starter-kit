/**
 * Security alerts: which events we record, when a message to the operators is worth sending, and what it says.
 * Pure. The recording and the sending live in supabase/functions/_shared/securityEvents.ts. A message never carries secrets, request bodies or personal data.
 */
export type SecurityEventType = "webhook_signature_failed" | "large_withdrawal" | "payout_volume_spike" | "repeated_failed_sign_ins" | "ledger_mismatch" | "ledger_attention";
export type Severity = "warning" | "critical";

export const SEVERITY: Record<SecurityEventType, Severity> = { webhook_signature_failed: "warning", large_withdrawal: "warning", payout_volume_spike: "critical", repeated_failed_sign_ins: "warning", ledger_mismatch: "critical", ledger_attention: "warning" };

export const DEFAULT_LARGE_WITHDRAWAL_MINOR = 200_000_000;     // ₦2,000,000 in one withdrawal
export const DEFAULT_HOURLY_PAYOUT_MINOR = 5_000_000_000;      // ₦50,000,000 across the platform in one hour
/** Same event type: at most one message per window, so an attack on a webhook cannot flood the operators' channel. The database still records every event. */
export const NOTIFY_WINDOW_MS = 10 * 60_000;

/** An account with this many wrong passwords inside the window counts as a burst. Supabase Auth's own rate limits stay on; this only tells the operators. */
export const FAILED_SIGN_IN_THRESHOLD = 5;
export const FAILED_SIGN_IN_WINDOW_MS = 10 * 60_000;

export interface FailedAttempt { userId: string; atMs: number }
/** Accounts whose not-yet-reported failures inside the window reach the threshold, with how many. Pure; the caller passes only unreported attempts. */
export function failedSignInBursts(attempts: FailedAttempt[], nowMs: number, threshold = FAILED_SIGN_IN_THRESHOLD, windowMs = FAILED_SIGN_IN_WINDOW_MS): { userId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const a of attempts) if (nowMs - a.atMs <= windowMs && a.atMs <= nowMs) counts.set(a.userId, (counts.get(a.userId) ?? 0) + 1);
  return [...counts].filter(([, count]) => count >= threshold).map(([userId, count]) => ({ userId, count }));
}

export interface AlertThresholds { largeWithdrawalMinor: number; hourlyPayoutMinor: number }
export function parseThresholds(get: (k: string) => string | undefined): AlertThresholds {
  const num = (v: string | undefined, d: number) => { const n = Number(v); return v !== undefined && v !== "" && Number.isFinite(n) && n > 0 ? Math.floor(n) : d; };
  return { largeWithdrawalMinor: num(get("ALERT_LARGE_WITHDRAWAL_MINOR"), DEFAULT_LARGE_WITHDRAWAL_MINOR), hourlyPayoutMinor: num(get("ALERT_PAYOUT_HOURLY_MINOR"), DEFAULT_HOURLY_PAYOUT_MINOR) };
}

/** Which payout alerts does this withdrawal raise? `hourTotalMinor` already includes it. */
export function payoutAlerts(amountMinor: number, hourTotalMinor: number, t: AlertThresholds): SecurityEventType[] {
  const out: SecurityEventType[] = [];
  if (amountMinor >= t.largeWithdrawalMinor) out.push("large_withdrawal");
  if (hourTotalMinor >= t.hourlyPayoutMinor) out.push("payout_volume_spike");
  return out;
}

/** Send a message only if none of this type went out within the window. */
export function shouldNotify(lastNotifiedAtMs: number | null, nowMs: number, windowMs = NOTIFY_WINDOW_MS): boolean {
  return lastNotifiedAtMs === null || nowMs - lastNotifiedAtMs >= windowMs;
}

const TITLES: Record<SecurityEventType, string> = {
  webhook_signature_failed: "A webhook arrived with a bad signature",
  large_withdrawal: "Large withdrawal requested",
  payout_volume_spike: "Payout volume is unusually high",
  repeated_failed_sign_ins: "Repeated failed sign-ins on one account",
  ledger_mismatch: "The money ledger does not add up",
  ledger_attention: "The daily money check needs a look",
};
/** Keys that are safe to show in a chat message. Anything else in `detail` stays in the database only. */
const SAFE_KEYS = ["source", "reason", "amountMajor", "currency", "hourTotalMajor", "count"] as const;

export function formatAlert(type: SecurityEventType, detail: Record<string, unknown>, severity: Severity = SEVERITY[type]): string {
  const lines = SAFE_KEYS.filter((k) => detail[k] !== undefined && detail[k] !== null).map((k) => `${k}: ${String(detail[k]).slice(0, 80)}`);
  return [`${severity === "critical" ? "🚨" : "⚠️"} TES security: ${TITLES[type]}`, ...lines].join("\n");
}
