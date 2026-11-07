/**
 * Daily money check. Two kinds of test, and they are treated differently on purpose:
 *
 *   1. Ledger integrity: facts that must be exactly true if the ledger is sound. Any failure is an alarm, with no tolerance.
 *      - every transfer has equal debits and credits;
 *      - no wallet or escrow account is below zero;
 *      - an order or sourcing request that has finished holds no money in escrow.
 *   2. Provider balance: what the ledger says TES holds, against what the payment provider says it holds. These will not match to the kobo in real life
 *      (provider fees, money still in transit to the balance, refunds in progress), so a difference inside a tolerance is normal; the signal is a
 *      difference that is large or that keeps growing.
 *
 * Pure: the caller passes the numbers. Money is in minor units (kobo). Covered by reconciliation.test.ts.
 */
export type Severity = "ok" | "warning" | "critical";
export type FindingCode = "ledger_unbalanced" | "negative_balance" | "escrow_left_after_settlement" | "provider_drift" | "provider_drift_growing";

export interface LedgerSnapshot {
  currency: string;
  /** Transfers whose debits and credits differ. */
  unbalancedTransactions: number;
  /** Wallet or escrow accounts with a negative balance. */
  negativeAccounts: number;
  /** Finished orders or sourcing requests that still hold money in escrow, and how much. */
  settledEscrowAccounts: number;
  settledEscrowMinor: number;
  /** What the ledger says TES holds in total: every account except the outside world. */
  heldMinor: number;
}

export interface Thresholds {
  /** A difference to the provider balance up to this size is normal. */
  toleranceMinor: number;
  /** A difference this many times the tolerance is critical rather than a warning. */
  criticalMultiple: number;
  /** The difference grew by more than this since the last run. */
  growthMinor: number;
}
export const DEFAULT_THRESHOLDS: Thresholds = { toleranceMinor: 5_000_000, criticalMultiple: 10, growthMinor: 2_000_000 };   // ₦50,000 / ×10 / ₦20,000

export interface Finding { code: FindingCode; severity: Exclude<Severity, "ok">; message: string }
export interface Assessment { currency: string; severity: Severity; findings: Finding[]; driftMinor: number | null }

const major = (minor: number, currency: string) => `${(Math.abs(minor) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })} ${currency}`;

/** Read thresholds from settings; anything missing or not a sensible number falls back to the default. */
export function parseReconThresholds(get: (k: string) => string | undefined): Thresholds {
  const num = (k: string, fallback: number, min: number) => { const v = get(k); const n = Number(v); return v !== undefined && v !== "" && Number.isFinite(n) && n >= min ? Math.floor(n) : fallback; };
  return {
    toleranceMinor: num("RECON_TOLERANCE_MINOR", DEFAULT_THRESHOLDS.toleranceMinor, 0),
    criticalMultiple: num("RECON_CRITICAL_MULTIPLE", DEFAULT_THRESHOLDS.criticalMultiple, 2),
    growthMinor: num("RECON_GROWTH_MINOR", DEFAULT_THRESHOLDS.growthMinor, 0),
  };
}

/**
 * `providerMinor` is the provider's balance, or null when it could not be read (not configured, or unreachable): the provider comparison is then skipped,
 * never guessed. `previousDriftMinor` is the difference found on the previous run, if any.
 */
export function assess(s: LedgerSnapshot, providerMinor: number | null, previousDriftMinor: number | null, t: Thresholds = DEFAULT_THRESHOLDS): Assessment {
  const findings: Finding[] = [];
  const c = s.currency;
  if (s.unbalancedTransactions > 0) findings.push({ code: "ledger_unbalanced", severity: "critical", message: `${s.unbalancedTransactions} transfer(s) have debits and credits that differ. The ledger is no longer sound.` });
  if (s.negativeAccounts > 0) findings.push({ code: "negative_balance", severity: "critical", message: `${s.negativeAccounts} wallet or escrow account(s) are below zero.` });
  if (s.settledEscrowAccounts > 0) findings.push({ code: "escrow_left_after_settlement", severity: "warning", message: `${s.settledEscrowAccounts} finished order(s) or request(s) still hold ${major(s.settledEscrowMinor, c)} in escrow.` });

  let drift: number | null = null;
  if (providerMinor !== null) {
    drift = providerMinor - s.heldMinor;     // negative: the provider holds less than the ledger says TES owes
    const size = Math.abs(drift);
    if (size > t.toleranceMinor) {
      const critical = size > t.toleranceMinor * t.criticalMultiple;
      findings.push({
        code: "provider_drift", severity: critical ? "critical" : "warning",
        message: drift < 0 ? `The provider holds ${major(drift, c)} less than the ledger says TES holds.` : `The provider holds ${major(drift, c)} more than the ledger says TES holds.`,
      });
    }
    if (previousDriftMinor !== null && Math.abs(drift - previousDriftMinor) > t.growthMinor && size > t.toleranceMinor / 2 && !findings.some((f) => f.code === "provider_drift")) {
      findings.push({ code: "provider_drift_growing", severity: "warning", message: `The difference to the provider balance moved by ${major(drift - previousDriftMinor, c)} since the last check.` });
    }
  }
  const severity: Severity = findings.some((f) => f.severity === "critical") ? "critical" : findings.length > 0 ? "warning" : "ok";
  return { currency: c, severity, findings, driftMinor: drift };
}
