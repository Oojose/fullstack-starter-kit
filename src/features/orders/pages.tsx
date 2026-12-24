import { nextStep, needsMyAction, isOpen, type Viewer } from "@/features/home/nextStep";
import type { Order } from "@/types/domain";
import { DISPUTE_CATEGORIES } from "@/types/trust";
import { TrackingPanel } from "@/features/trust/TrackingPanel";
import { OrderProgress } from "@/components/ui/OrderProgress";
import { useParams, Link, useNavigate } from "@/lib/router-compat";
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { ordersRepository, paymentsRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { useEndOfList } from "@/lib/useEndOfList";
import type { Cursor } from "@/lib/pageCursor";
import { useRole } from "@/app/RoleContext";
import { pushToast } from "@/lib/toast-store";
import { CommunicationTimeline } from "@/features/communication/CommunicationTimeline";
import { AgentActivityTrail } from "@/features/communication/AgentActivityTrail";
import { CheckInControl } from "@/features/agent/CheckInControl";
import { ContractClause, InspectionAgreementCard, FeeShareControl, HandoverCodeCard, inspectionActive } from "@/features/orders/ContractControls";
import { deliveryFeeSharesFunded } from "@/shared/escrowpayMultiPayee";
import { MoneyBreakdown } from "@/components/ui/MoneyBreakdown";
import { orderBreakdown, orderStage } from "@/lib/breakdown";
import { AgreeAgentPanel, ChooseAgentPanel } from "@/features/orders/DeliveryAssignmentPanels";
import { TransporterPaymentPanel } from "@/features/transporters/TransporterPaymentPanel";
import { transportersRepository } from "@/lib/repositories";
import { toMinor } from "@/lib/settlement";
import { CallLogger } from "@/features/communication/CallLogger";
import { DisputeThread } from "@/features/orders/DisputeThread";
import { HandoverForm, HandoverSummary, ReceiptForm, DeliveryRequirements } from "@/features/orders/DeliveryProtocol";
import type { OrderStatus } from "@/types/domain";
import { useRealtimeOrders } from "@/lib/realtime/hooks";
import { routeBase } from "@/app/nav";
import { InAppNotice } from "@/components/ui/InAppNotice";
import { MarketplaceCheckoutControl } from "@/features/orders/MarketplaceCheckoutControl";
import { EscrowPaySetupPanel } from "@/features/orders/EscrowPaySetupPanel";

const STATUS_TONE: Record<OrderStatus, StatusTone> = {
  DRAFT: "neutral", SUBMITTED: "pending", APPROVED: "active", FUNDED: "active",
  IN_FULFILLMENT: "active", SHIPPED: "active", AT_RISK: "warning",
  DELIVERED_PENDING_REVIEW: "pending", DISPUTED: "danger", SETTLED: "success",
  CLOSED: "neutral", REJECTED: "danger", CANCELLED: "neutral", REFUNDED: "info", RESOLVED: "success",
};

export function OrdersListPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { role } = useRole();
  const navigate = useNavigate();
  const pages = useInfiniteQuery({
    queryKey: ["orders", "pages", role], initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) => ordersRepository.listPage(pageParam),
    getNextPageParam: (last) => last.next,
  });
  const { isLoading, isError, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  const data = pages.data?.pages.flatMap((p) => p.rows);
  useRealtimeOrders();
  const [query, setQuery] = useState("");
  const viewer: Viewer = role === "seller" ? "seller" : role === "agent" ? "agent" : "buyer";
  const [bucket, setBucket] = useState<"all" | "action" | "active" | "done">("all");
  const rows = (data ?? []).filter((o) => {
    const q = query.trim().toLowerCase();
    const party = (role === "seller" ? o.buyerName : o.sellerName) ?? "";
    if (q && !`${o.itemSummary} ${party} ${o.id}`.toLowerCase().includes(q)) return false;
    if (bucket === "action") return needsMyAction(o, viewer);   // same rule as Home: only orders where this person is the one holding things up
    if (bucket === "active") return isOpen(o) && !needsMyAction(o, viewer);
    if (bucket === "done") return !isOpen(o);
    return true;
  });

  // Orders arrive 50 at a time, the next batch starting before the reader reaches the end. A search or a filter must look at every order, so while one is active the rest are fetched too.
  const filtering = query.trim() !== "" || bucket !== "all";
  const more = !!hasNextPage && !isFetchingNextPage;
  useEffect(() => { if (filtering && more) fetchNextPage(); }, [filtering, more, fetchNextPage, data?.length]);
  const sentinelRef = useEndOfList(() => fetchNextPage(), more && !filtering);
  if (!role) return null;

  return (
    <div className="space-y-6">
      {embedded ? <div className="flex justify-end">{role === "buyer" && <Link to="/buyer/orders/new"><Button>+ New order</Button></Link>}</div> : (
        <ScreenHeader eyebrow="TRADE WORKSPACE" title="Orders" description="Follow every agreement, payment and handover. Your queue makes the next action clear.">
          {role === "buyer" && <Link to="/buyer/orders/new"><Button>+ New order</Button></Link>}
        </ScreenHeader>
      )}
      {isLoading && <SkeletonRows />}
      {isError && <ErrorState message="Orders couldn't load. Nothing has changed on any order." onRetry={() => refetch()} />}
      {data && data.length === 0 && (
        <EmptyState icon={ShoppingCart} title="No orders yet" description="Orders you create or receive will show up here."
          actionLabel={role === "buyer" ? "Browse sellers" : undefined} onAction={role === "buyer" ? () => navigate("/buyer/sellers") : undefined} />
      )}
      {data && data.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search item, party or ID" aria-label="Search orders"
            className="min-h-10 w-full rounded-control border border-border bg-surface px-3 text-[13.5px] sm:w-64" />
          {([["all", "All"], ["action", "Needs you"], ["active", "Waiting on others"], ["done", "Closed"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setBucket(k)} aria-pressed={bucket === k}
              className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium ${bucket === k ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>{label}</button>
          ))}
        </div>
      )}
      {data && data.length > 0 && rows.length === 0 && (
        <EmptyState icon={ShoppingCart} title="No orders match" description="Try a different search or filter." actionLabel="Clear filters" onAction={() => { setQuery(""); setBucket("all"); }} />
      )}
      {rows.length > 0 && (
        <>
        <div className="space-y-2 md:hidden" aria-label="Orders">
          {rows.map((o) => {
            const step = nextStep(o, viewer);
            return (
              <Link key={o.id} to={`/${routeBase(role)}/orders/${o.id}`} className="block rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                <Card className="space-y-3 transition-colors hover:bg-canvas">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words text-[13.5px] font-semibold text-ink">{o.itemSummary}</p>
                    <StatusBadge tone={STATUS_TONE[o.status]}>{o.status.replaceAll("_", " ").toLowerCase()}</StatusBadge>
                  </div>
                  <div className="flex items-end justify-between gap-3 border-t border-border/70 pt-2.5">
                    <div className="min-w-0"><p className="truncate text-[12.5px] text-body">{role === "seller" ? o.buyerName : o.sellerName}</p><p className={`mt-1 text-[12px] ${step.needsYou ? "font-semibold text-ink" : "text-body"}`}>{step.label}</p></div>
                    <p className="shrink-0 text-[13.5px] font-semibold tabular-nums text-ink">{money(o.total, o.currency)}</p>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
        <div className="hidden overflow-x-auto rounded-2xl border border-border/75 bg-surface shadow-subtle md:block">
          <table className="w-full text-left text-[13.5px]">
            <caption className="sr-only">Orders</caption>
            <thead className="border-b border-border text-meta uppercase text-body">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Order</th>
                <th scope="col" className="px-4 py-2.5 font-medium">{role === "seller" ? "Buyer" : "Seller"}</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id} className="border-b border-border/75 last:border-0 hover:bg-canvas/70">
                  <td className="px-4 py-3"><Link to={`/${routeBase(role)}/orders/${o.id}`} className="font-medium text-primary hover:underline">{o.itemSummary}</Link></td>
                  <td className="px-4 py-3 text-body">{role === "seller" ? o.buyerName : o.sellerName}</td>
                  <td className="px-4 py-3"><StatusBadge tone={STATUS_TONE[o.status]}>{o.status.replaceAll("_", " ").toLowerCase()}</StatusBadge><p className={`mt-1 text-[12px] ${nextStep(o, viewer).needsYou ? "font-medium text-ink" : "text-body"}`}>{nextStep(o, viewer).label}</p></td>
                  <td className="px-4 py-3 text-right">{money(o.total, o.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(hasNextPage || isFetchingNextPage) && <div ref={sentinelRef} className="py-3 text-center text-[12.5px] text-body" role="status">{isFetchingNextPage ? "Loading more…" : ""}</div>}
        </div>
        </>
      )}
    </div>
  );
}

const SETTLEMENT_TEXT: Record<string, string> = {
  receipt_confirmed: "the buyer confirmed receipt.",
  buyer_agreed: "the buyer approved early payment release during inspection.",
  window_expired: "the inspection window closed with no dispute.",
  dispute_resolved: "a platform admin resolved the dispute.",
};

function useCountdown(endsAt: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return Math.max(0, new Date(endsAt).getTime() - now);
}

/** Makes the contract visible: how long the buyer has left, and what happens at zero. */
function InspectionBanner({ endsAt, role, onExpired }: { endsAt: string; role: string | null; onExpired: () => void }) {
  const left = useCountdown(endsAt);
  useEffect(() => { if (left === 0) onExpired(); }, [left === 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = Math.floor(left / 3_600_000), m = Math.floor((left % 3_600_000) / 60_000), sec = Math.floor((left % 60_000) / 1000);
  const text = left === 0 ? "Window closed — provider release verification required" : `${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s left`;
  return (
    <div role="status" className="rounded-card border border-warning/30 bg-warning-subtle p-3 text-[13px]">
      <p className="font-medium text-ink">24-hour inspection · {text}</p>
      <p className="mt-0.5 text-body">
        {role === "buyer"
          ? "Receipt confirmed. Report a problem before the timer ends. At zero, the payment provider’s funding status and any open dispute determine the next step. Seller payouts are unavailable in this test environment; no real money is held or released."
          : "The buyer is inspecting the delivery. This order uses a test payment flow; no real money is held or released, and seller payouts are unavailable."}
      </p>
    </div>
  );
}

function DisputeForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [category, setCategory] = useState<string>("not_as_described");
  const [requested, setRequested] = useState("");
  const qc = useQueryClient();
  const dispute = useMutation({
    mutationFn: () => ordersRepository.openDispute(order.id, reason, {
      category, requestedOutcome: requested, amountMinor: Math.round(order.total * 100), currency: order.currency,
      parties: [{ user_id: order.buyerId, party_role: "buyer", name: order.buyerName }, { user_id: order.sellerId, party_role: "seller", name: order.sellerName }, ...(order.agentId ? [{ user_id: order.agentId, party_role: "transporter", name: "Transporter" }] : [])],
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["order", order.id] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["my-disputes"] });
      pushToast("warning", "Dispute opened. The order is marked as disputed while a mediator reviews the case.");
      onDone();
    },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const tooShort = reason.trim().length < 20;
  return (
    <div className="space-y-3 rounded-control border border-danger/20 bg-danger/5 p-3">
      <div>
        <label htmlFor="dispute-cat" className="text-[13px] font-medium">What kind of problem is it?</label>
        <select id="dispute-cat" value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 min-h-10 w-full rounded-control border border-border bg-surface px-2.5 text-[13px]">
          {DISPUTE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="dispute-reason" className="text-[13px] font-medium">What happened?</label>
        <textarea id="dispute-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. 15 of the 120 crates arrived spoiled; I have photos." className="mt-1 w-full rounded-control border border-border px-2.5 py-1.5 text-[13px]" />
        {reason && tooShort && <p className="text-[12px] text-body">A little more detail helps the mediator (at least 20 characters).</p>}
      </div>
      <div>
        <label htmlFor="dispute-req" className="text-[13px] font-medium">What would you like to happen?</label>
        <input id="dispute-req" value={requested} onChange={(e) => setRequested(e.target.value)} placeholder="e.g. A refund for the spoiled crates" className="mt-1 min-h-10 w-full rounded-control border border-border px-2.5 text-[13px]" />
      </div>
      <p className="text-[12.5px] text-body">The order is marked as disputed while the case is reviewed. Any provider-held payment follows the provider’s terms and the final dispute outcome. You can add photos and notes on the case page afterwards.</p>
      <div className="flex gap-2">
        <Button variant="destructive" disabled={tooShort} loading={dispute.isPending} onClick={() => dispute.mutate()}>Submit dispute</Button>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

export function OrderDetailPage() {
  const { orderId } = useParams();
  const { role, userId } = useRole();
  const qc = useQueryClient();
  const [disputing, setDisputing] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["order", orderId], queryFn: () => ordersRepository.get(orderId!) });
  const feePaymentQuery = useQuery({
    queryKey: ["payments", orderId],
    queryFn: () => paymentsRepository.listForOrder(orderId!),
    enabled: Boolean(orderId && Number(data?.deliveryFee ?? 0) > 0),
  });
  const hasTransporter = Boolean(data?.agentId || data?.selectedDeliveryAgentId);
  const transporterStatus = useQuery({ queryKey: ["order-transporter-status", orderId], queryFn: () => transportersRepository.status(orderId!), enabled: (role === "buyer" || role === "seller") && hasTransporter });
  const offAppTransporter = Boolean(transporterStatus.data && !transporterStatus.data.claimed);   // Unclaimed managed accounts cannot accept handover or provider payment.

  const advance = useMutation({
    // Route to the right command based on the order's current status (SHIPPED -> SHIPPED is not a valid transition).
    mutationFn: () => (data!.status === "SHIPPED" ? ordersRepository.markDelivered(orderId!) : ordersRepository.markShipped(orderId!)),
    onSuccess: async () => {
      const updated = await qc.fetchQuery({ queryKey: ["order", orderId], queryFn: () => ordersRepository.get(orderId!) });
      qc.invalidateQueries({ queryKey: ["orders"] });
      pushToast("success", `Marked as ${(updated?.status ?? "").replaceAll("_", " ").toLowerCase()}.`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (isLoading) return <Skeleton className="h-64" />;
  if (isError || !data) return <ErrorState message="This order could not be opened. It may be unavailable or you may not have permission to view it." onRetry={() => void refetch()} />;
  if (!role) return null;

  const buyerCanAct = role === "buyer" && data.status === "DELIVERED_PENDING_REVIEW";
  const feeMinor = toMinor(data.deliveryFee ?? 0);
  const deliveryFeeRows = (feePaymentQuery.data ?? []).filter((payment) => payment.payeeRole === "delivery_agent");
  const feeUnpaid = feeMinor > 0 && (feePaymentQuery.isLoading || feePaymentQuery.isError || !deliveryFeeSharesFunded({
    feeMinor, payer: data.feePayer ?? "seller_pays", buyerId: data.buyerId, sellerId: data.sellerId, deliveryAgentId: data.agentId ?? "",
    payments: deliveryFeeRows.map((payment) => ({
      payerId: payment.payerId ?? "", payeeId: payment.payeeId ?? "", providerFeePayer: payment.providerFeePayer, amount: payment.amount, payeeRole: payment.payeeRole,
      providerLastStatus: payment.providerStatus, status: payment.status,
    })),
  }));
  // With an assigned transporter, the AGENT records the handover (with the buyer's code); the seller only self-delivers when no agent is assigned.
  const sellerCanAdvance = role === "seller" && (data.status === "IN_FULFILLMENT" || (data.status === "SHIPPED" && (!data.agentId || offAppTransporter)));
  const preFunding = data.status === "SUBMITTED" || data.status === "APPROVED";
  const isParty = role === "buyer" || role === "seller";
  const awaitingTerms = role === "buyer" && data.status === "SUBMITTED" && !data.termsAcceptedAt;

  return (
    <div className="max-w-3xl space-y-4">
      <div><Link to={role === "agent" ? "/transporter/deliveries" : `/${routeBase(role)}/orders`} className="inline-flex min-h-9 items-center rounded-control px-2 text-[13px] font-medium text-primary hover:bg-primary-subtle">← {role === "agent" ? "Deliveries" : "Orders"}</Link></div>
      <header className="rounded-[18px] border border-border bg-surface px-4 py-5 shadow-subtle sm:px-6"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">ORDER DETAILS</p><h1 className="mt-1.5 !text-[25px] !font-semibold !tracking-[-0.035em] sm:!text-[30px]">{data.itemSummary}</h1><p className="mt-2 text-[13px] text-body">A shared record of terms, payment, delivery and confirmation.</p></header>
      <InAppNotice compact />
      <Card className="space-y-3">
        <div className="flex items-center justify-between"><span className="text-body">Status</span><StatusBadge tone={STATUS_TONE[data.status]}>{data.status.replaceAll("_", " ").toLowerCase()}</StatusBadge></div>
        <div className="flex items-center justify-between"><span className="text-body">{role === "seller" ? "Buyer" : "Seller"}</span><span>{role === "seller" ? data.buyerName : data.sellerName}</span></div>
        <div className="flex items-center justify-between"><span className="text-body">Total</span><span className="font-medium">{money(data.total, data.currency)}</span></div>
        <div className="flex items-center justify-between"><span className="text-body">Delivery deadline</span><span>{data.deliveryDeadline ?? "—"}</span></div>
        {data.agentId && <div className="flex items-center justify-between"><span className="text-body">Transporter</span><span>Assigned</span></div>}
        {data.deliveryCity && <div className="flex items-center justify-between"><span className="text-body">Delivering to</span><span>{data.deliveryCity}</span></div>}
        {data.distanceKm != null && (
          <div className="flex items-center justify-between">
            <span className="text-body">Distance / ETA</span>
            <span>{data.distanceKm} km{data.estimatedMinutes != null ? ` · ~${data.estimatedMinutes} min` : data.deliveryMode ? " · long haul, ETA to be negotiated" : ""}</span>
          </div>
        )}
        {data.deliveryFee != null && (
          <div className="flex items-center justify-between">
            <span className="text-body">Delivery fee</span>
            <span>{money(data.deliveryFee, data.currency)} ({data.feePayer?.replaceAll("_", " ")})</span>
          </div>
        )}
      </Card>

      {(isParty || role === "agent") && data.status !== "DRAFT" && <OrderProgress status={data.status} termsAcceptedAt={data.termsAcceptedAt} viewer={role as "buyer" | "seller" | "agent"} />}

      {isParty && preFunding && <InspectionAgreementCard order={data} role={role as "buyer" | "seller"} />}
      {(isParty || role === "agent") && data.status !== "REJECTED" && data.status !== "CANCELLED" && <MoneyBreakdown breakdown={orderBreakdown(data)} stage={orderStage(data)} currency={data.currency} />}
      {isParty && !preFunding && data.status !== "REJECTED" && data.status !== "CANCELLED" && <ContractClause order={data} />}

      {awaitingTerms && <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">Waiting for {data.sellerName} to accept this order. The payment step becomes available after they accept.</p>}
      {role === "seller" && data.status === "SUBMITTED" && !data.termsAcceptedAt && <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">Accept this order from <b>Requests</b> after reviewing the exact specifications and seller marketplace terms.</p>}
      {role === "seller" && data.status === "SUBMITTED" && data.termsAcceptedAt && <p role="status" className="rounded-control bg-canvas px-3 py-2 text-[13px] text-body">You accepted this order and the marketplace terms. The buyer can now continue to the order’s payment step.</p>}
      {isParty && data.status === "SUBMITTED" && (role === "buyer" || role === "seller") && <EscrowPaySetupPanel role={role} />}
      {role === "buyer" && data.status === "SUBMITTED" && data.termsAcceptedAt && <MarketplaceCheckoutControl orderId={data.id} />}

      {role === "buyer" && data.status === "FUNDED" && data.deliverySelectionMode === "buyer_seller_agree" && data.selectedDeliveryAgentId && !data.deliveryAgentAgreedByBuyer && <AgreeAgentPanel order={data} />}
      {role === "seller" && data.status === "FUNDED" && !data.agentId && <ChooseAgentPanel order={data} />}
      {isParty && hasTransporter && transporterStatus.isError && <ErrorState message="Transporter payment details could not be checked. No payout will be attempted." onRetry={() => void transporterStatus.refetch()} />}
      {(isParty || (role === "agent" && (data.agentId === userId || data.selectedDeliveryAgentId === userId))) && hasTransporter && !transporterStatus.isLoading && !transporterStatus.isError && !["REJECTED", "CANCELLED", "REFUNDED"].includes(data.status) && <TransporterPaymentPanel deliveryAgentId={data.agentId ?? ""} orderId={data.id} role={role as "buyer" | "seller" | "agent"} isOnApp={Boolean(transporterStatus.data?.claimed)} deliveryFee={data.deliveryFee ?? 0} buyerId={data.buyerId ?? ""} sellerId={data.sellerId ?? ""} feePayer={data.feePayer ?? "seller_pays"} />}
      {isParty && <FeeShareControl order={data} role={role as "buyer" | "seller"} userId={userId ?? ""} transporterClaimed={Boolean(transporterStatus.data?.claimed)} transporterStatusLoading={transporterStatus.isLoading} />}
      {role === "buyer" && data.status === "SHIPPED" && !offAppTransporter && <HandoverCodeCard order={data} />}
      {role === "agent" && data.status === "SHIPPED" && data.agentId === userId && <><DeliveryRequirements order={data} /><HandoverForm order={data} /></>}
      {role === "agent" && data.agentId === userId && ["IN_FULFILLMENT", "SHIPPED"].includes(data.status) && <CheckInControl orderId={data.id} />}

      {data.status === "DELIVERED_PENDING_REVIEW" && data.receiptConfirmedAt && data.inspectionEndsAt && inspectionActive(data) && <InspectionBanner endsAt={data.inspectionEndsAt} role={role} onExpired={() => qc.invalidateQueries({ queryKey: ["order", orderId] })} />}
      {data.status === "DELIVERED_PENDING_REVIEW" && !data.receiptConfirmedAt && role !== "buyer" && <p role="status" className="rounded-control bg-canvas px-3 py-2 text-[13px] text-body">Delivered — waiting for the buyer to confirm receipt. In live mode, the payment provider will not release the seller payment until they do.</p>}
      {data.status === "SETTLED" && data.settlementReason && (
        <p className="rounded-control bg-success-subtle px-3 py-2 text-[13px] text-body">Payment release recorded — {SETTLEMENT_TEXT[data.settlementReason] ?? "the provider recorded release under the agreed terms."}</p>
      )}

      {(isParty || role === "agent") && data.handoverReport && <HandoverSummary order={data} viewer={role as "buyer" | "seller" | "agent"} />}
      {role === "seller" && ["FUNDED", "IN_FULFILLMENT", "SHIPPED"].includes(data.status) && <DeliveryRequirements order={data} />}
      {buyerCanAct && !disputing && <ReceiptForm order={data} inspection={inspectionActive(data)} onReport={() => setDisputing(true)} />}
      {buyerCanAct && disputing && <DisputeForm order={data} onDone={() => setDisputing(false)} />}

      {sellerCanAdvance && (
        <div className="space-y-1.5">
          <Button variant="secondary" loading={advance.isPending} disabled={data.status === "IN_FULFILLMENT" && feeUnpaid} onClick={() => advance.mutate()}>
            {data.status === "IN_FULFILLMENT" ? "Mark shipped" : offAppTransporter ? "Mark delivered (by your transporter)" : "Mark delivered (self-delivery)"}
          </Button>
          {data.status === "IN_FULFILLMENT" && feeUnpaid && <p className="text-[12.5px] text-body">Waiting for every agreed delivery-fee share to be confirmed by EscrowPay before you can ship.</p>}
        </div>
      )}
      {role === "seller" && data.status === "SHIPPED" && data.agentId && !offAppTransporter && <p className="text-[13px] text-body">Shipped. The transporter will record the handover with the buyer's code.</p>}
      {role === "seller" && data.status === "SHIPPED" && offAppTransporter && <p className="text-[13px] text-body">Shipped. Once your transporter reaches the buyer, mark it delivered. The buyer then confirms receipt, which triggers the payment provider’s release process.</p>}

      {data.status === "DISPUTED" && <p className="text-[13px] text-danger">Under dispute. The order remains paused while the case is reviewed. <Link to={`/${routeBase(role)}/disputes`} className="font-medium underline">Open the case</Link></p>}
      {!["DRAFT", "SUBMITTED", "DISPUTED", "CLOSED", "SETTLED", "REFUNDED"].includes(data.status) && (isParty || role === "agent") && !(role === "buyer") && (
        <p className="text-[13px] text-body">Something wrong with this order? <Link to={`/${routeBase(role)}/disputes/new?order=${data.id}`} className="font-medium text-primary hover:underline">Report a problem</Link></p>
      )}
      <TrackingPanel order={data} role={role as "buyer" | "seller" | "agent"} />
      {(data.status === "DISPUTED" || data.status === "SETTLED" || data.status === "REFUNDED") && (isParty || role === "agent") && data.settlementReason !== "receipt_confirmed" && <DisputeThread subject={{ id: data.id, kind: "order", status: data.status, hasAgent: Boolean(data.agentId) }} viewer={role as "buyer" | "seller" | "agent"} />}

      {data.agentId && <AgentActivityTrail orderId={data.id} />}

      {/* Counterparty is the seller from the buyer's screen, the buyer from the seller's screen —
          this is who a call/message on this order would be with. Click-to-contact deep links
          need the counterparty's published contact info, which this build doesn't collect yet
          (see CallLogger's comment); "Log a call" itself works regardless. */}
      <CallLogger orderId={data.id} counterpartyId={role === "seller" ? data.buyerId : data.sellerId} />

      <CommunicationTimeline orderId={data.id} />
    </div>
  );
}
