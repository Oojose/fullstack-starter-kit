import { serviceClient, jsonResponse, errorResponse } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { providerConfig, verifyTransaction } from "../_shared/paymentProvider.ts";
import { listTransactions } from "../_shared/virtualAccount.ts";
import { processDedicatedDeposit, ALERT_OUTCOMES } from "../_shared/dvaDeposit.ts";
import { paymentAlert } from "../_shared/dvaProvision.ts";

/**
 * Cron (every ~10 min, header x-cron-secret). Catches what webhooks missed or delivered late:
 *  1. lists Paystack's successful transactions for the last N hours (default 48, max 168);
 *  2. every virtual-account transfer with no wallet_deposits row goes through the SAME verified path as the webhook (processDedicatedDeposit),
 *     so it is credited, held for review, or alerted — never credited twice (deposit_record is idempotent per reference);
 *  3. writes PAYMENT_ALERT rows for conditions a person must look at: held deposits over 24h, accounts stuck 'requested', credited deposits with no
 *     ledger entry, withdrawals stuck over 30 min. Alerts are de-duplicated per kind per day. Read them via payment_ops_overview().
 * It never changes a ledger entry itself and never guesses. NOT run against a live account.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const secret = Deno.env.get("CRON_SECRET");
    if (!secret || req.headers.get("x-cron-secret") !== secret) return jsonResponse({ error: "Forbidden." }, 403);
    const cfg = providerConfig(); if (!cfg) return jsonResponse({ ok: true, checked: 0, note: "provider not configured" });
    const db = serviceClient();
    const url = new URL(req.url);
    const hours = Math.min(Math.max(Number(url.searchParams.get("hours") ?? 48) || 48, 1), 168);
    const to = new Date(), from = new Date(to.getTime() - hours * 3_600_000);

    let checked = 0, credited = 0, held = 0, alerts = 0, errors = 0;
    for (let page = 1; page <= 10; page++) {
      let txs: { reference?: string; channel?: string; authorization?: { channel?: string } }[];
      try { txs = await listTransactions(cfg, { from: from.toISOString(), to: to.toISOString(), page, perPage: 100 }); } catch { errors++; break; }
      if (!txs.length) break;
      for (const t of txs) {
        if (!t.reference || (t.channel ?? t.authorization?.channel) !== "dedicated_nuban") continue;
        checked++;
        const { data: known } = await db.from("wallet_deposits").select("id").eq("provider", "paystack").eq("provider_ref", t.reference).maybeSingle();
        if (known) continue;
        try {
          const outcome = await processDedicatedDeposit({
            verify: (ref) => verifyTransaction(cfg, ref),
            findAccount: async (n) => (await db.from("virtual_accounts").select("id, user_id, currency, account_number, provider_customer_code, status").eq("provider", "paystack").eq("account_number", n).maybeSingle()).data ?? null,
            record: async (a) => { const { data, error } = await db.rpc("deposit_record", { p_provider: "paystack", p_ref: a.reference, p_user: a.userId, p_source: "virtual_account", p_amount: a.amountMinor, p_currency: a.currency, p_verified: true, p_payer: a.payer }); if (error) throw new Error("deposit record failed"); return String(data); },
          }, { reference: t.reference });
          await db.from("payment_webhook_events").upsert({ provider: "paystack", event_id: `reconcile:${t.reference}`, reference: t.reference, outcome: outcome }, { onConflict: "provider,event_id", ignoreDuplicates: true });
          if (outcome === "credited") credited++; else if (outcome === "held") held++;
          if (ALERT_OUTCOMES.has(outcome)) { await paymentAlert(db, `reconcile_${outcome}`, t.reference); alerts++; }
        } catch { errors++; }                                              // try again next run
      }
      if (txs.length < 100) break;
    }

    // Standing conditions. One alert per kind per day so a persistent problem isn't re-reported every 10 minutes.
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString(), now = Date.now();
    const raise = async (kind: string, n: number) => {
      if (n <= 0) return;
      const { data: dup } = await db.from("audit_log").select("id").eq("action", "PAYMENT_ALERT").eq("metadata->>kind", kind).gt("created_at", dayAgo).limit(1);
      if (!dup?.length) { await paymentAlert(db, kind, null, { count: n }); alerts++; }
    };
    const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
    await raise("held_deposits_over_24h", await count(db.from("wallet_deposits").select("id", { count: "exact", head: true }).eq("status", "held").lt("created_at", dayAgo)));
    await raise("virtual_accounts_stuck_requested", await count(db.from("virtual_accounts").select("id", { count: "exact", head: true }).eq("status", "requested").lt("requested_at", new Date(now - 30 * 60_000).toISOString())));
    await raise("withdrawals_stuck_over_30_min", await count(db.from("withdrawal_requests").select("id", { count: "exact", head: true }).in("status", ["requested", "processing"]).lt("processed_at", new Date(now - 30 * 60_000).toISOString())));
    const { data: recent } = await db.from("wallet_deposits").select("provider_ref").eq("status", "credited").eq("provider", "paystack").gt("created_at", from.toISOString()).limit(500);
    let missing = 0;
    for (const d of recent ?? []) { const { data: l } = await db.from("financial_ledger").select("id").eq("idempotency_key", `deposit:paystack:${d.provider_ref}:c`).limit(1); if (!l?.length) missing++; }
    await raise("credited_without_ledger_entry", missing);
    const { count: fails } = await db.from("payment_webhook_events").select("event_id", { count: "exact", head: true }).in("outcome", ["verify_failed", "amount_or_currency_mismatch", "customer_mismatch"]).gt("received_at", new Date(now - 3_600_000).toISOString());
    await raise("repeated_webhook_failures_1h", (fails ?? 0) >= 3 ? (fails ?? 0) : 0);

    return jsonResponse({ ok: true, windowHours: hours, checked, credited, held, alerts, errors });
  } catch (e) { return errorResponse(e); }
});
