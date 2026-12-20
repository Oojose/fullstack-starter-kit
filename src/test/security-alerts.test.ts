import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { failedSignInBursts, FAILED_SIGN_IN_WINDOW_MS, payoutAlerts, shouldNotify, formatAlert, parseThresholds, NOTIFY_WINDOW_MS, DEFAULT_LARGE_WITHDRAWAL_MINOR, DEFAULT_HOURLY_PAYOUT_MINOR } from "../shared/securityAlerts";

const t = { largeWithdrawalMinor: 1000, hourlyPayoutMinor: 5000 };
describe("payoutAlerts", () => {
  it("is quiet for normal withdrawals", () => expect(payoutAlerts(100, 900, t)).toEqual([]));
  it("flags one large withdrawal", () => expect(payoutAlerts(1000, 1000, t)).toEqual(["large_withdrawal"]));
  it("flags a busy hour even when each withdrawal is small", () => expect(payoutAlerts(100, 5000, t)).toEqual(["payout_volume_spike"]));
  it("can raise both", () => expect(payoutAlerts(2000, 6000, t)).toEqual(["large_withdrawal", "payout_volume_spike"]));
});
describe("shouldNotify", () => {
  it("sends the first message", () => expect(shouldNotify(null, 1)).toBe(true));
  it("stays quiet inside the window, then sends again", () => {
    expect(shouldNotify(0, NOTIFY_WINDOW_MS - 1)).toBe(false);
    expect(shouldNotify(0, NOTIFY_WINDOW_MS)).toBe(true);
  });
});
describe("formatAlert", () => {
  it("shows only safe fields", () => {
    const m = formatAlert("webhook_signature_failed", { source: "payment-webhook", reason: "invalid signature", authorization: "Bearer secret", body: "{\"card\":1}" });
    expect(m).toContain("payment-webhook"); expect(m).not.toMatch(/secret|card|Bearer/);
  });
  it("marks a payout spike as critical", () => expect(formatAlert("payout_volume_spike", {})).toContain("🚨"));
});
describe("parseThresholds", () => {
  it("defaults", () => expect(parseThresholds(() => undefined)).toEqual({ largeWithdrawalMinor: DEFAULT_LARGE_WITHDRAWAL_MINOR, hourlyPayoutMinor: DEFAULT_HOURLY_PAYOUT_MINOR }));
  it("ignores nonsense", () => expect(parseThresholds(() => "-5").largeWithdrawalMinor).toBe(DEFAULT_LARGE_WITHDRAWAL_MINOR));
});
describe("wiring", () => {
  for (const f of ["ingest-whatsapp-webhook", "ingest-telegram-webhook"])
    it(`${f} records a failed signature`, () => expect(readFileSync(`supabase/functions/${f}/index.ts`, "utf8")).toContain('reportSecurityEvent("webhook_signature_failed"'));
  for (const f of ["payment-webhook", "payout-webhook"])
    it(`${f} is retired and cannot mutate payment or wallet state`, () => {
      const source = readFileSync(`supabase/functions/${f}/index.ts`, "utf8");
      expect(source).toContain("RETIRED_FAIL_CLOSED");
      expect(source).toContain("status: 410");
      expect(source).not.toContain("reportSecurityEvent");
      expect(source).not.toContain("ledger_post");
      expect(source).not.toContain("initiateTransfer");
    });
  it("alerting can never break the caller", () => expect(readFileSync("supabase/functions/_shared/securityEvents.ts", "utf8")).toMatch(/catch \(e\)[\s\S]*console\.error/));
  it("events table is append-only and server-written", () => {
    const sql = readFileSync("supabase/migrations/20261105130000_security_events.sql", "utf8");
    expect(sql).toMatch(/revoke insert on security_events from anon, authenticated/);
    expect(sql).toMatch(/security_events_append_only/);
  });
});

describe("failedSignInBursts", () => {
  const now = 1_000_000_000;
  const at = (userId: string, agoMs: number) => ({ userId, atMs: now - agoMs });
  it("is quiet below the threshold", () => expect(failedSignInBursts([1, 2, 3, 4].map((i) => at("a", i * 1000)), now)).toEqual([]));
  it("reports an account at five", () => expect(failedSignInBursts([1, 2, 3, 4, 5].map((i) => at("a", i * 1000)), now)).toEqual([{ userId: "a", count: 5 }]));
  it("counts each account separately", () => expect(failedSignInBursts([...[1, 2, 3].map((i) => at("a", i)), ...[1, 2, 3].map((i) => at("b", i))], now)).toEqual([]));
  it("ignores attempts outside the window and in the future", () => {
    const old = [1, 2, 3, 4, 5].map(() => at("a", FAILED_SIGN_IN_WINDOW_MS + 1));
    expect(failedSignInBursts(old, now)).toEqual([]);
    expect(failedSignInBursts([1, 2, 3, 4, 5].map(() => ({ userId: "a", atMs: now + 5 })), now)).toEqual([]);
  });
  it("is wired: hook migration, cron job, config", () => {
    const sql = readFileSync("supabase/migrations/20261106140000_failed_sign_in_alerts.sql", "utf8");
    expect(sql).toMatch(/grant execute on function hook_password_verification_attempt\(jsonb\) to supabase_auth_admin/);
    expect(sql).toMatch(/'repeated_failed_sign_ins'/);
    expect(sql).toMatch(/exception when others then/);
    expect(readFileSync("supabase/functions/check-failed-sign-ins/index.ts", "utf8")).toMatch(/requireCronSecret/);
    expect(readFileSync("supabase/config.toml", "utf8")).toMatch(/\[functions\.check-failed-sign-ins\]/);
  });
});
