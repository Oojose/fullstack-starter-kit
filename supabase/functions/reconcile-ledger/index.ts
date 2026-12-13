import { serviceClient, jsonResponse, errorResponse, requireCronSecret } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { providerConfig, getBalances } from "../_shared/paymentProvider.ts";
import { assess, parseReconThresholds, type LedgerSnapshot } from "../_shared/reconciliation.ts";
import { reportSecurityEvent } from "../_shared/securityEvents.ts";

/** Cron (once a day, header x-cron-secret). Checks the money ledger is sound and compares it with the payment provider's balance, per currency.
 *  Records one row per currency in reconciliation_runs and alerts the operators when something is off. Never moves or corrects money.
 *  If the provider cannot be reached the integrity checks still run and the provider comparison is skipped for that run. NOT run against a live account. */
const INTEGRITY = new Set(["ledger_unbalanced", "negative_balance"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    requireCronSecret(req, "This job");
    const db = serviceClient();
    const { data: rows, error } = await db.rpc("ledger_integrity_snapshot");
    if (error) throw error;

    const cfg = providerConfig();
    let provider: Record<string, number> | null = null;
    if (cfg) { try { provider = await getBalances(cfg); } catch (e) { console.error("provider balance unavailable", e instanceof Error ? e.message : "unknown"); } }
    const thresholds = parseReconThresholds((k) => Deno.env.get(k));

    const results: { currency: string; severity: string }[] = [];
    for (const r of rows ?? []) {
      const snapshot: LedgerSnapshot = {
        currency: String(r.ccy), unbalancedTransactions: Number(r.unbalanced_transactions), negativeAccounts: Number(r.negative_accounts),
        settledEscrowAccounts: Number(r.settled_escrow_accounts), settledEscrowMinor: Number(r.settled_escrow_minor), heldMinor: Number(r.held_minor),
      };
      const { data: prev } = await db.from("reconciliation_runs").select("drift_minor").eq("currency", snapshot.currency).not("drift_minor", "is", null).order("run_at", { ascending: false }).limit(1);
      const previousDrift = prev?.[0]?.drift_minor != null ? Number(prev[0].drift_minor) : null;
      const providerMinor = provider && snapshot.currency in provider ? provider[snapshot.currency]! : null;

      const a = assess(snapshot, providerMinor, previousDrift, thresholds);
      const { error: insErr } = await db.from("reconciliation_runs").insert({
        currency: snapshot.currency, severity: a.severity, held_minor: snapshot.heldMinor, provider_minor: providerMinor, drift_minor: a.driftMinor, snapshot, findings: a.findings,
      });
      if (insErr) throw insErr;
      if (a.severity !== "ok") {
        const integrity = a.findings.some((f) => INTEGRITY.has(f.code));
        await reportSecurityEvent(integrity ? "ledger_mismatch" : "ledger_attention", { currency: snapshot.currency, count: a.findings.length, reason: a.findings[0]?.code });
      }
      results.push({ currency: snapshot.currency, severity: a.severity });
    }
    return jsonResponse({ ok: true, providerChecked: provider !== null, results });
  } catch (e) { return errorResponse(e); }
});
