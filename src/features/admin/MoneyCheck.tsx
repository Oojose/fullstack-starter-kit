import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { backofficeRepository, type ReconciliationRun } from "@/lib/repositories";

const TONE: Record<ReconciliationRun["severity"], StatusTone> = { ok: "success", warning: "warning", critical: "danger" };
const LABEL: Record<ReconciliationRun["severity"], string> = { ok: "All good", warning: "Needs a look", critical: "Act now" };

/** Exact to the kobo: this is a money check, so rounding to whole naira would hide the very differences it exists to show. */
const exact = (minor: number, currency: string) => {
  try { return new Intl.NumberFormat("en-NG", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100); }
  catch { return `${(minor / 100).toFixed(2)} ${currency}`; }
};
const signed = (minor: number, currency: string) => (minor > 0 ? "+" : minor < 0 ? "−" : "") + exact(Math.abs(minor), currency);
const when = (iso: string) => new Date(iso).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });

/** The daily money check: is the ledger sound, and does it match what the payment provider holds? Read-only; nothing here moves money. */
export function MoneyCheck() {
  const runs = useQuery({ queryKey: ["bo-reconciliation"], queryFn: () => backofficeRepository.reconciliationRuns(60), staleTime: 60_000 });
  const latest = new Map<string, ReconciliationRun>();
  for (const r of runs.data ?? []) if (!latest.has(r.currency)) latest.set(r.currency, r);   // newest first

  return (
    <section className="space-y-2" aria-labelledby="moneycheck-h">
      <h2 id="moneycheck-h" className="text-[15px]">Daily money check</h2>
      <p className="text-[12.5px] text-body">Every night we check that every transfer balances, no wallet or escrow is below zero, finished orders hold no escrow, and the ledger matches the payment provider's balance. A small difference to the provider is normal (fees and money in transit); a large or growing one is not.</p>
      {runs.isLoading ? <SkeletonRows />
        : runs.isError ? <ErrorState message={runs.error instanceof Error ? runs.error.message : "Could not load the money check."} onRetry={() => runs.refetch()} />
        : (runs.data ?? []).length === 0 ? <EmptyState icon={ShieldCheck} title="No check has run yet" description="The first one appears after the nightly job runs. See supabase/DEPLOY_AND_UNBLOCK.md to schedule it." />
        : (<>
          <div className="grid gap-2 sm:grid-cols-2">
            {[...latest.values()].map((r) => (
              <Card key={r.currency} className="space-y-2">
                <div className="flex items-center justify-between gap-2"><p className="text-[14px] font-semibold">{r.currency}</p><StatusBadge tone={TONE[r.severity]}>{LABEL[r.severity]}</StatusBadge></div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
                  <dt className="text-body">Ledger says TES holds</dt><dd className="text-right font-medium">{exact(r.heldMinor, r.currency)}</dd>
                  <dt className="text-body">Provider says</dt><dd className="text-right font-medium">{r.providerMinor === null ? "Not checked" : exact(r.providerMinor, r.currency)}</dd>
                  <dt className="text-body">Difference</dt><dd className="text-right font-medium">{r.driftMinor === null ? "—" : signed(r.driftMinor, r.currency)}</dd>
                </dl>
                {r.findings.length > 0 && <ul className="space-y-1">{r.findings.map((f) => <li key={f.code} className="rounded-control bg-canvas px-2.5 py-1.5 text-[12.5px]">{f.message}</li>)}</ul>}
                <p className="text-[12px] text-body">Checked {when(r.runAt)}</p>
              </Card>
            ))}
          </div>
          <details className="rounded-control border border-border bg-surface">
            <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-[13.5px] font-medium">Earlier checks</summary>
            <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-[13px]">
              <thead className="border-y border-border text-meta uppercase text-body"><tr><th className="px-3 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Currency</th><th className="px-3 py-2 font-medium">Result</th><th className="px-3 py-2 text-right font-medium">Difference</th></tr></thead>
              <tbody>{runs.data!.map((r) => <tr key={r.id} className="border-b border-border last:border-0"><td className="px-3 py-2">{when(r.runAt)}</td><td className="px-3 py-2">{r.currency}</td><td className="px-3 py-2"><StatusBadge tone={TONE[r.severity]}>{LABEL[r.severity]}</StatusBadge></td><td className="px-3 py-2 text-right">{r.driftMinor === null ? "—" : signed(r.driftMinor, r.currency)}</td></tr>)}</tbody>
            </table></div>
          </details>
        </>)}
    </section>
  );
}
