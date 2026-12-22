import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gavel } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { adminRepository, weightsValid, type FeeRuleVersion } from "@/lib/repositories";
import { computeDeliveryFee, DEFAULT_FEE_RULES, type FeeRule, type VehicleMode } from "@/lib/delivery/calc";
import { rankCandidates, type CandidateStats, type DispatchWeights } from "@/lib/dispatch";
import { DisputeThread } from "@/features/orders/DisputeThread";
import { HandoverSummary, ReportsComparison } from "@/features/orders/DeliveryProtocol";
import { money } from "@/lib/format";
import { pushToast } from "@/lib/toast-store";
import type { Order } from "@/types/domain";
import { PublishBar, NumberField } from "./PublishBar";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

// ------------------------------------------------------------------ Disputes
function ResolveForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<0 | 100 | null>(null);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { data: decision, isLoading: decisionLoading, isError: decisionError, refetch: refetchDecision } = useQuery({
    queryKey: ["admin-order-dispute-decision", order.id],
    queryFn: () => adminRepository.getOrderDisputeDecision(order.id),
  });
  const sellerPct = decision?.sellerPercent ?? choice;
  const decisionRecorded = decision?.sellerPercent === 0 || decision?.sellerPercent === 100;
  const legacyDecision = !decisionRecorded && ["approved_for_provider_refund", "closed_no_refund", "provider_refunded"].includes(String(decision?.resolutionStatus ?? ""));
  const noteValue = decisionRecorded ? (decision?.note ?? "") : note;
  const resolve = useMutation({
    mutationFn: () => {
      if (sellerPct !== 0 && sellerPct !== 100) throw new Error("Choose a supported dispute outcome.");
      if (!noteValue.trim()) throw new Error("A resolution note is required.");
      return adminRepository.resolveDispute(order.id, sellerPct, noteValue);
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["admin-disputes"] });
      qc.invalidateQueries({ queryKey: ["admin-order-dispute-decision", order.id] });
      if (result.settled) {
        pushToast("success", sellerPct === 0 ? "EscrowPay confirmed the buyer refund and any completed delivery fee." : "EscrowPay confirmed the seller-side release.");
        onDone();
      } else {
        setConfirming(false);
        pushToast("warning", result.auditLogIncomplete
          ? "The provider state was checked, but the progress audit could not be saved. The order remains open; retry the same recorded decision."
          : result.blocked
            ? "The decision is saved. Provider settlement is waiting for sandbox verification; no final payout or refund is confirmed."
            : "The decision is saved. Provider settlement is still processing; no final payout or refund is confirmed.");
      }
    },
    onError: (e) => pushToast("error", errMsg(e)),
  });

  if (decisionLoading) return <Skeleton className="h-48" />;
  if (decisionError) return <ErrorState message="The saved dispute decision could not be checked. No new settlement action was started." onRetry={() => void refetchDecision()} />;

  const outcomeText = sellerPct === 0
    ? "Refund buyer: seller, deal-agent and platform payee transactions are returned to the buyer. A transporter is paid only if delivery was completed."
    : sellerPct === 100
      ? "Release seller: seller, deal-agent and platform payee transactions are released. A transporter is paid only if delivery was completed; otherwise the delivery fee is returned to the buyer."
      : "Choose an outcome. Order disputes currently support a full buyer refund or a full seller-side release; partial order splits remain disabled until EscrowPay sandbox behavior is verified.";

  return (
    <Card className="space-y-4">
      <div><p className="text-[15px] font-semibold text-ink">{order.itemSummary}</p><p className="text-[13px] text-body">{order.buyerName} ↔ {order.sellerName} · order value {money(order.total, order.currency)}{order.deliveryFee != null ? ` · delivery ${money(order.deliveryFee, order.currency)}` : ""}</p></div>
      <HandoverSummary order={order} viewer="admin" />
      <ReportsComparison order={order} />
      <DisputeThread subject={{ id: order.id, kind: "order", status: order.status, hasAgent: Boolean(order.agentId) }} viewer="admin" />
      {legacyDecision && <p role="alert" className="rounded-control bg-danger-subtle p-3 text-sm text-danger">A legacy dispute outcome exists without an immutable decision snapshot. This case is locked for manual reconciliation; no new provider action can be started.</p>}
      <div className="space-y-2">
        <p className="text-[13px] font-medium">Dispute outcome</p>
        <div role="group" aria-label="Choose dispute outcome" className="grid grid-cols-2 gap-2">
          <button type="button" disabled={decisionRecorded || legacyDecision} onClick={() => setChoice(0)} aria-pressed={sellerPct === 0} className={`min-h-11 rounded-control border px-3 text-[13px] font-medium transition-colors ${sellerPct === 0 ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>Refund buyer</button>
          <button type="button" disabled={decisionRecorded || legacyDecision} onClick={() => setChoice(100)} aria-pressed={sellerPct === 100} className={`min-h-11 rounded-control border px-3 text-[13px] font-medium transition-colors ${sellerPct === 100 ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>Release seller</button>
        </div>
        <p className="text-[13px] text-body" aria-live="polite">{outcomeText}</p>
        <p className="text-xs text-muted-foreground">Deal-agent and platform shares follow the selected seller outcome. Partial order splits are intentionally unavailable until provider sandbox verification.</p>
      </div>
      <div>
        <label htmlFor="res-note" className="mb-1 block text-[13px] font-medium">Resolution note (sent to both parties and kept in the audit log)</label>
        <input id="res-note" value={noteValue} onChange={(e) => setNote(e.target.value)} disabled={decisionRecorded || legacyDecision} className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px] disabled:opacity-70" placeholder="Explain the evidence and outcome" />
      </div>
      {legacyDecision ? <Button variant="ghost" onClick={onDone}>Close</Button> : decisionRecorded ? (
        <div className="space-y-2 rounded-control bg-warning-subtle p-3 text-[13px]">
          <p className="font-medium text-ink">The {sellerPct === 0 ? "buyer-refund" : "seller-release"} decision is saved and cannot be changed.</p>
          <p>Retrying applies the same recorded decision. TES will not mark funds as settled until EscrowPay confirms each payee transaction.</p>
          <Button loading={resolve.isPending} onClick={() => resolve.mutate()}>Retry provider settlement</Button>
          <Button variant="ghost" onClick={onDone}>Close</Button>
        </div>
      ) : !confirming ? (
        <div className="flex gap-2"><Button disabled={sellerPct === null || !noteValue.trim() || legacyDecision} onClick={() => setConfirming(true)}>Review resolution</Button><Button variant="ghost" onClick={onDone}>Close</Button></div>
      ) : (
        <div role="alert" className="space-y-2 rounded-control bg-warning-subtle p-3 text-[13px]">
          <p className="font-medium text-ink">This decision is immutable and may trigger separate provider transactions. It cannot be changed after submission.</p>
          <p>{outcomeText}</p>
          <div className="flex gap-2"><Button variant="destructive" loading={resolve.isPending} onClick={() => resolve.mutate()}>Confirm and record decision</Button><Button variant="ghost" onClick={() => setConfirming(false)}>Back</Button></div>
        </div>
      )}
    </Card>
  );
}

function SourcingResolveForm({ d, onDone }: { d: { id: string; productType: string; clientName: string; sourcerName: string | null; escrowMinor: number; currency: string; sourcerAmountMinor: number; deliveryAgentAmountMinor: number; platformAmountMinor: number; deliveryCompleted: boolean; sourcerPercent: number | null; resolutionNote: string | null; sourcerSettlementMinor: number | null; deliverySettlementMinor: number | null; decisionConflict: boolean }; onDone: () => void }) {
  const qc = useQueryClient();
  const [draftPct, setDraftPct] = useState(50);
  const [draftNote, setDraftNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [settlementPending, setSettlementPending] = useState(false);
  const decisionRecorded = d.sourcerPercent !== null;
  const pct = decisionRecorded ? Number(d.sourcerPercent) : draftPct;
  const noteValue = decisionRecorded ? (d.resolutionNote ?? "") : draftNote;
  const computedSourcerMinor = Math.floor((d.sourcerAmountMinor * Math.round(pct * 100)) / 10_000);
  const computedDeliveryMinor = d.deliveryCompleted ? d.deliveryAgentAmountMinor : 0;
  const savedTargetsConflict = decisionRecorded && (
    (d.sourcerSettlementMinor != null && Number(d.sourcerSettlementMinor) !== computedSourcerMinor)
    || (d.deliverySettlementMinor != null && Number(d.deliverySettlementMinor) !== computedDeliveryMinor)
  );
  const decisionConflict = d.decisionConflict || (decisionRecorded && !noteValue.trim()) || savedTargetsConflict;
  const savedDecision = (decisionRecorded && !decisionConflict) || settlementPending;
  const sourcerMinor = decisionRecorded && d.sourcerSettlementMinor != null ? Number(d.sourcerSettlementMinor) : computedSourcerMinor;
  const deliveryMinor = decisionRecorded && d.deliverySettlementMinor != null ? Number(d.deliverySettlementMinor) : computedDeliveryMinor;
  const clientMinor = Math.max(0, d.escrowMinor - sourcerMinor - deliveryMinor);
  const providerTotal = d.sourcerAmountMinor + d.deliveryAgentAmountMinor + d.platformAmountMinor;
  const allocationValid = providerTotal === d.escrowMinor && clientMinor >= 0 && !decisionConflict;
  const resolve = useMutation({
    mutationFn: () => adminRepository.resolveSourcingDispute(d.id, pct, noteValue),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["admin-sourcing-disputes"] });
      if (result.settled) {
        pushToast("success", pct === 0 ? "EscrowPay confirmed the client refund and any completed delivery fee." : "EscrowPay confirmed the sourcing dispute settlement.");
        onDone();
      } else {
        setSettlementPending(true);
        setConfirming(false);
        pushToast("warning", result.blocked
          ? "The decision is saved. Provider release/refund execution is waiting for sandbox verification; no funds operation was sent."
          : "The decision is saved. Provider settlement is still processing; no final payout or refund is confirmed.");
      }
    },
    onError: (e) => pushToast("error", errMsg(e)),
  });
  return (
    <Card className="space-y-4">
      <div><p className="text-[15px] font-semibold text-ink">{d.productType}</p><p className="text-[13px] text-body">{d.clientName}{d.sourcerName ? ` ↔ ${d.sourcerName}` : ""} · in escrow {money(d.escrowMinor / 100, d.currency)}</p></div>
      <DisputeThread subject={{ id: d.id, kind: "sourcing", status: "DISPUTED" }} viewer="admin" />
      {decisionConflict && <p role="alert" className="rounded-control bg-danger-subtle p-3 text-sm text-danger">Saved sourcing settlement metadata is inconsistent across payees. No new provider operation can be started; manual reconciliation is required.</p>}
      <div>
        <label htmlFor="src-pct" className="mb-1 block text-[13px] font-medium">Sourcer receives {pct}% of their recorded payee allocation. {d.deliveryCompleted ? "The transporter is paid because delivery is recorded as complete." : "The transporter is paid only if delivery was completed."} The platform share is returned to the client.</label>
        <input id="src-pct" type="range" min={0} max={100} step={5} value={pct} disabled={savedDecision || decisionConflict} onChange={(e) => setDraftPct(Number(e.target.value))} className="w-full disabled:opacity-60" />
      </div>
      <div className="space-y-1 rounded-control bg-canvas p-3 text-[13.5px]" aria-live="polite">
        <div className="flex justify-between"><span className="text-body">Sourcer paid</span><span className="font-medium">{money(sourcerMinor / 100, d.currency)}</span></div>
        {d.deliveryAgentAmountMinor > 0 && <div className="flex justify-between"><span className="text-body">Transporter paid</span><span className="font-medium">{money(deliveryMinor / 100, d.currency)}</span></div>}
        <div className="flex justify-between"><span className="text-body">Client refunded</span><span className="font-medium">{money(clientMinor / 100, d.currency)}</span></div>
        <p className="text-xs text-muted-foreground">Platform fee of {money(d.platformAmountMinor / 100, d.currency)} is included in the client refund.</p>
        {!allocationValid && <p role="alert" className="text-sm text-destructive">Provider payee totals do not match the recorded escrow. Resolution is disabled until the amounts are reconciled.</p>}
        {decisionRecorded && !decisionConflict && <p className="text-xs text-muted-foreground">Saved decision: {money((d.sourcerSettlementMinor ?? sourcerMinor) / 100, d.currency)} to the Sourcer and {money((d.deliverySettlementMinor ?? deliveryMinor) / 100, d.currency)} to the transporter.</p>}
      </div>
      <div><label htmlFor="src-note" className="mb-1 block text-[13px] font-medium">Resolution note (sent to both parties and kept in the audit log)</label><input id="src-note" value={noteValue} onChange={(e) => setDraftNote(e.target.value)} disabled={savedDecision || decisionConflict} className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px] disabled:opacity-70" /></div>
      {decisionConflict ? (
        <Button variant="ghost" onClick={onDone}>Close</Button>
      ) : savedDecision ? (
        <div className="space-y-2 rounded-control bg-warning-subtle p-3 text-[13px]">
          <p className="font-medium text-ink">The sourcing dispute decision is saved and cannot be changed.</p>
          <p>Retrying applies the same payee release/refund targets. TES updates the settlement ledger only after EscrowPay confirms the final amounts.</p>
          <div className="flex gap-2"><Button loading={resolve.isPending} disabled={!allocationValid} onClick={() => resolve.mutate()}>Retry provider settlement</Button><Button variant="ghost" onClick={onDone}>Close</Button></div>
        </div>
      ) : !confirming ? (
        <div className="flex gap-2"><Button disabled={!noteValue.trim() || !allocationValid} onClick={() => setConfirming(true)}>Review resolution</Button><Button variant="ghost" onClick={onDone}>Close</Button></div>
      ) : (
        <div role="alert" className="space-y-2 rounded-control bg-warning-subtle p-3 text-[13px]">
          <p className="font-medium text-ink">This decision records exact provider payee targets and cannot be changed after submission.</p>
          <p>Sourcer release: {money(sourcerMinor / 100, d.currency)}. Transporter release: {money(deliveryMinor / 100, d.currency)}. Client refund: {money(clientMinor / 100, d.currency)}.</p>
          <div className="flex gap-2"><Button variant="destructive" loading={resolve.isPending} disabled={!allocationValid} onClick={() => resolve.mutate()}>Confirm and settle</Button><Button variant="ghost" onClick={() => setConfirming(false)}>Back</Button></div>
        </div>
      )}
    </Card>
  );
}

export function AdminDisputesPage() {
  const { data: srcDisputes, isError: srcDisputesError, refetch: refetchSrcDisputes } = useQuery({ queryKey: ["admin-sourcing-disputes"], queryFn: () => adminRepository.listSourcingDisputes() });
  const [srcOpen, setSrcOpen] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-disputes"], queryFn: () => adminRepository.listDisputes() });
  if (isLoading) return <Skeleton className="h-32" />;
  if (isError) return <ErrorState message="Disputes couldn't load." onRetry={() => refetch()} />;
  const open = data?.find((o) => o.id === openId);
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Dispute resolution" description="Review case evidence and recorded handovers. Any outcome is confirmed and audited before money is moved." />
      {srcDisputesError && <ErrorState message="Sourcing disputes could not load. The order-dispute queue is still available below." onRetry={() => void refetchSrcDisputes()} />}
      {!data?.length && !srcDisputes?.length && !srcDisputesError && <EmptyState icon={Gavel} title="No open disputes" description="When a buyer reports a problem inside the inspection window, it shows up here." />}
      {(srcDisputes ?? []).length > 0 && (
        <section aria-label="Sourcing disputes" className="space-y-2"><h2>Sourcing disputes</h2>
          {srcDisputes!.map((d) => srcOpen === d.id ? <SourcingResolveForm key={d.id} d={d} onDone={() => setSrcOpen(null)} /> : (
            <button key={d.id} className="block w-full text-left" onClick={() => setSrcOpen(d.id)}><Card className="flex items-center justify-between gap-3 hover:bg-canvas"><div><p className="text-[13.5px] font-medium">{d.productType}</p><p className="text-[12.5px] text-body">{d.clientName}{d.sourcerName ? ` ↔ ${d.sourcerName}` : ""}</p></div><div className="text-right"><p className="text-[13.5px] font-medium">{money(d.escrowMinor / 100, d.currency)}</p><StatusBadge tone="danger">disputed</StatusBadge></div></Card></button>
          ))}
        </section>
      )}
      {open && <ResolveForm order={open} onDone={() => setOpenId(null)} />}
      <ul className="space-y-2">
        {data?.filter((o) => o.id !== openId).map((o) => (
          <li key={o.id}><button className="block w-full text-left" onClick={() => setOpenId(o.id)}>
            <Card className="flex items-center justify-between gap-3 hover:bg-canvas">
              <div><p className="text-[13.5px] font-medium">{o.itemSummary}</p><p className="text-[12.5px] text-body">{o.buyerName} ↔ {o.sellerName}</p></div>
              <div className="text-right"><p className="text-[13.5px] font-medium">{money(o.total, o.currency)}</p><StatusBadge tone="danger">disputed</StatusBadge></div>
            </Card></button></li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ Fee rules
const VEHICLES: VehicleMode[] = ["bicycle", "bike", "car", "van", "truck"];

export function AdminFeesPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-fees"], queryFn: () => adminRepository.listFeeRules() });
  const [vehicle, setVehicle] = useState<VehicleMode>("bike");
  const active = data?.find((r) => r.vehicle === vehicle && r.isActive);
  const [rule, setRule] = useState<FeeRule>(DEFAULT_FEE_RULES.bike);
  useEffect(() => { if (active) setRule({ baseFee: active.baseFee, perKmRate: active.perKmRate, crossCityMultiplier: active.crossCityMultiplier }); }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading) return <Skeleton className="h-48" />;
  if (isError) return <ErrorState message="Fee rules couldn't load." onRetry={() => refetch()} />;
  const valid = [rule.baseFee, rule.perKmRate, rule.crossCityMultiplier].every(Number.isFinite) && rule.crossCityMultiplier >= 1;
  const preview = (km: number) => (valid ? computeDeliveryFee({ distanceKm: km, rule, payer: "seller_pays", orderValue: 100_000, commissionPct: 0 }).deliveryFee : 0);
  const history = (data ?? []).filter((r) => r.vehicle === vehicle).slice(0, 6);
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Delivery fees" description="Review fee rules and test example routes before publishing a change. Updates remain auditable." />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Vehicle type">
        {VEHICLES.map((v) => <button key={v} aria-pressed={v === vehicle} onClick={() => setVehicle(v)} className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium capitalize ${v === vehicle ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>{v}</button>)}
      </div>
      <Card className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField id="base" label="Base fee" value={rule.baseFee} onChange={(n) => setRule({ ...rule, baseFee: n })} suffix="NGN" />
          <NumberField id="perkm" label="Per kilometre" value={rule.perKmRate} onChange={(n) => setRule({ ...rule, perKmRate: n })} suffix="NGN/km" />
          <NumberField id="cross" label="Cross-city multiplier" value={rule.crossCityMultiplier} step={0.05} onChange={(n) => setRule({ ...rule, crossCityMultiplier: n })} suffix="×" />
        </div>
        {!valid && <p role="alert" className="text-[13px] text-danger">Enter valid numbers; the cross-city multiplier must be at least 1.</p>}
        <div className="grid gap-2 rounded-control bg-canvas p-3 text-[13.5px] sm:grid-cols-3" aria-live="polite">
          {[5, 20, 60].map((km) => <div key={km}><p className="text-[12px] text-body">{km} km</p><p className="font-semibold">{money(preview(km), "NGN")}</p></div>)}
        </div>
      </Card>
      <PublishBar label={`Publish ${vehicle} rule`} disabled={!valid} summary={`Base ${rule.baseFee}, ${rule.perKmRate}/km, ×${rule.crossCityMultiplier} cross-city`}
        onPublish={async (note) => { try { await adminRepository.publishFeeRule(vehicle, rule, note); await qc.invalidateQueries({ queryKey: ["admin-fees"] }); pushToast("success", "Fee rule published."); } catch (e) { pushToast("error", errMsg(e)); throw e; } }} />
      <HistoryList rows={history.map((h: FeeRuleVersion) => ({ id: h.id, active: h.isActive, text: `Base ${h.baseFee} · ${h.perKmRate}/km · ×${h.crossCityMultiplier}`, note: h.note, at: h.createdAt }))} />
    </div>
  );
}

function HistoryList({ rows }: { rows: { id: string; active: boolean; text: string; note: string | null; at: string }[] }) {
  if (!rows.length) return null;
  return (
    <div><h2 className="mb-2">History</h2>
      <ul className="space-y-1.5">{rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-3 py-2 text-[13px]">
          <span>{r.text}{r.note && <span className="text-body"> — {r.note}</span>}</span>
          <span className="flex items-center gap-2 text-body">{new Date(r.at).toLocaleDateString()}{r.active && <StatusBadge tone="success">active</StatusBadge>}</span>
        </li>))}</ul>
    </div>
  );
}

// ------------------------------------------------------------------ Commission
export function AdminCommissionPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-commission"], queryFn: () => adminRepository.listCommission() });
  const active = data?.find((c) => c.isActive);
  const [pct, setPct] = useState(5);
  useEffect(() => { if (active) setPct(active.pct); }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading) return <Skeleton className="h-40" />;
  if (isError) return <ErrorState message="Commission settings couldn't load." onRetry={() => refetch()} />;
  const valid = Number.isFinite(pct) && pct >= 0 && pct <= 100;
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Commission" description="Review platform commission rules and their effective dates before publishing changes." />
      <Card className="space-y-3">
        <NumberField id="pct" label="Platform commission on deal value" value={pct} step={0.25} onChange={setPct} suffix="%" />
        <Button variant="ghost" onClick={() => setPct(0)}>Prepare the 0% launch pilot</Button>
        {!valid && <p role="alert" className="text-[13px] text-danger">Commission must be between 0 and 100%.</p>}
        {pct === 0 && valid && <p role="status" className="rounded-control border border-border bg-surface p-3 text-[13.5px]">Pilot rate: no platform commission will be charged on new orders after this rate is published. Orders already funded keep their original terms.</p>}
        <p className="rounded-control bg-canvas p-3 text-[13.5px]" aria-live="polite">On a {money(100_000, "NGN")} deal the platform earns <b>{money(valid ? Math.round(100_000 * pct / 100) : 0, "NGN")}</b>. Orders already funded keep the rate they were created with.</p>
      </Card>
      <PublishBar label="Publish commission rate" disabled={!valid} summary={`${pct}% on new orders`} defaultNote={pct === 0 ? "0% launch pilot for the initial 90 days. Review before reintroducing the 3.55% rate, once active and returning users justify it." : ""}
        onPublish={async (note) => { try { await adminRepository.publishCommission(pct, note); await qc.invalidateQueries({ queryKey: ["admin-commission"] }); pushToast("success", "Commission rate published."); } catch (e) { pushToast("error", errMsg(e)); throw e; } }} />
      <HistoryList rows={(data ?? []).slice(0, 8).map((c) => ({ id: c.id, active: c.isActive, text: `${c.pct}%`, note: c.note, at: c.createdAt }))} />
    </div>
  );
}

// ------------------------------------------------------------------ Dispatch weights
const WEIGHT_FIELDS: { key: keyof DispatchWeights; label: string; hint: string }[] = [
  { key: "availabilityWeight", label: "Availability", hint: "Transporter is currently available" },
  { key: "serviceAreaMatchWeight", label: "Service area", hint: "Works in the pickup city" },
  { key: "categoryMatchWeight", label: "Vehicle match", hint: "Right vehicle for the job" },
  { key: "acceptancePerformanceWeight", label: "Acceptance rate", hint: "Accepts offers they receive" },
  { key: "completionPerformanceWeight", label: "Completion rate", hint: "Finishes jobs they accept" },
  { key: "reliabilityWeight", label: "Reliability", hint: "Fewer declines and expiries" },
  { key: "ratingWeight", label: "Rating", hint: "Average buyer/seller rating" },
  { key: "activeWorkloadPenalty", label: "Workload penalty", hint: "Subtracted per job in progress" },
  { key: "recentFailurePenalty", label: "Recent-failure penalty", hint: "Subtracted after a recent failed job" },
];
const SAMPLE: (CandidateStats & { name: string })[] = [
  { name: "Reliable veteran", isAvailable: true, serviceAreaMatches: true, categoryMatches: true, totalOffered: 80, totalAccepted: 72, totalDeclined: 6, totalExpired: 2, totalCompleted: 70, totalFailed: 2, rating: 4.8, activeWorkload: 1, lastFailureAt: null },
  { name: "Fast but flaky", isAvailable: true, serviceAreaMatches: true, categoryMatches: true, totalOffered: 40, totalAccepted: 38, totalDeclined: 1, totalExpired: 1, totalCompleted: 28, totalFailed: 10, rating: 4.1, activeWorkload: 0, lastFailureAt: new Date(Date.now() - 86_400_000).toISOString() },
  { name: "Brand-new transporter", isAvailable: true, serviceAreaMatches: true, categoryMatches: true, totalOffered: 0, totalAccepted: 0, totalDeclined: 0, totalExpired: 0, totalCompleted: 0, totalFailed: 0, rating: 0, activeWorkload: 0, lastFailureAt: null },
  { name: "Busy top performer", isAvailable: true, serviceAreaMatches: true, categoryMatches: true, totalOffered: 120, totalAccepted: 115, totalDeclined: 3, totalExpired: 2, totalCompleted: 113, totalFailed: 2, rating: 4.9, activeWorkload: 4, lastFailureAt: null },
];

export function AdminDispatchPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-weights"], queryFn: () => adminRepository.getActiveWeights() });
  const [w, setW] = useState<DispatchWeights | null>(null);
  useEffect(() => { if (data) setW(data); }, [data]);
  const ranked = useMemo(() => (w && weightsValid(w) ? rankCandidates(SAMPLE, w) : []), [w]);
  if (isError) return <ErrorState message="Dispatch weights couldn't load." onRetry={() => void refetch()} />;
  if (isLoading || !w) return <Skeleton className="h-64" />;
  const valid = weightsValid(w);
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Dispatch" description="Understand which eligible transporters are prioritised for each delivery offer." />
      <p className="text-[13.5px] text-body">Decides who gets a delivery offer first. Offers go to the top-ranked transporter; if they decline or time out, the next one is offered.</p>
      <Card className="grid gap-3 sm:grid-cols-3">
        {WEIGHT_FIELDS.map((f) => <div key={f.key}><NumberField id={f.key} label={f.label} value={w[f.key]} onChange={(n) => setW({ ...w, [f.key]: n })} /><p className="mt-0.5 text-[11.5px] text-body">{f.hint}</p></div>)}
        <NumberField id="timeout" label="Offer timeout" value={w.offerTimeoutMinutes} onChange={(n) => setW({ ...w, offerTimeoutMinutes: n })} suffix="min" />
      </Card>
      {!valid && <p role="alert" className="text-[13px] text-danger">Weights must be non-negative numbers and the timeout at least 1 minute.</p>}
      <div><h2 className="mb-2">Who would be offered first</h2>
        <ol className="space-y-1.5" aria-live="polite">{ranked.map((r) => (
          <li key={r.name} className="flex items-center justify-between rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]">
            <span><b className="mr-2 text-primary">#{r.rank}</b>{r.name}</span><span className="text-body">score {r.score.toFixed(1)}</span>
          </li>))}</ol>
        <p className="mt-1.5 text-[12px] text-body">Previewed against four sample transporters using the same scoring code dispatch runs.</p>
      </div>
      <PublishBar label="Publish dispatch weights" disabled={!valid} onPublish={async (note) => { try { await adminRepository.publishWeights(w, note); await qc.invalidateQueries({ queryKey: ["admin-weights"] }); pushToast("success", "Dispatch weights published."); } catch (e) { pushToast("error", errMsg(e)); } }} />
    </div>
  );
}
