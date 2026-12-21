import { useParams, Link } from "@/lib/router-compat";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Handshake } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/Button";
import { dealsRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { pushToast } from "@/lib/toast-store";
import { CheckInControl } from "@/features/agent/CheckInControl";
import { CallLogger } from "@/features/communication/CallLogger";
import { CommunicationTimeline } from "@/features/communication/CommunicationTimeline";
import type { Deal, DealStatus } from "@/types/domain";
import { useRealtimeDeals } from "@/lib/realtime/hooks";

const STAGE_ORDER: DealStatus[] = ["prospecting", "negotiating", "order_placed", "in_progress", "completed"];
const NEXT_LABEL: Record<DealStatus, string | null> = {
  prospecting: "Mark negotiating", negotiating: "Mark order placed", order_placed: "Mark in progress",
  in_progress: "Mark completed", completed: null, fell_through: null,
};

export function AgentDealsPage() {
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["deals"], queryFn: () => dealsRepository.listForAgent() });
  useRealtimeDeals();

  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="TRANSPORTER WORKSPACE" title="Deals" description="Keep buyer and seller discussions moving, record the agreed terms and link the deal to an order when ready.">
        <Link to="/transporter/deals/new"><Button>+ New deal</Button></Link>
      </ScreenHeader>
      {isLoading && <SkeletonRows />}
      {isError && <ErrorState message="Your deals could not load." onRetry={() => void refetch()} />}
      {!isLoading && !isError && data && data.length === 0 && <EmptyState icon={Handshake} title="No deals yet" description="Deals you broker between a buyer and a seller will show up here." />}
      {!isLoading && !isError && data && data.length > 0 && (
        <div className="space-y-2">
          {data.map((d) => (
            <Link key={d.id} to={`/transporter/deals/${d.id}`}>
              <Card className="flex flex-wrap items-center justify-between gap-2 hover:bg-canvas">
                <div>
                  <p className="text-[13.5px] font-medium">{d.buyerName} × {d.sellerName}</p>
                  <p className="text-[12.5px] text-body">{money(d.estValue, d.currency)} · {d.commissionPct}% commission · updated {d.lastActivity}</p>
                </div>
                <StatusBadge tone={d.status === "completed" ? "success" : d.status === "fell_through" ? "danger" : d.status === "negotiating" ? "pending" : "active"}>
                  {d.status.replace("_", " ")}
                </StatusBadge>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function AgentDealDetailPage() {
  const { dealId } = useParams();
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["deal", dealId], queryFn: () => dealsRepository.get(dealId!) });

  const advance = useMutation({
    mutationFn: (next: DealStatus) => dealsRepository.advance(dealId!, next).then(() => dealsRepository.get(dealId!) as Promise<Deal>),
    onSuccess: (deal) => {
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      qc.invalidateQueries({ queryKey: ["deals"] });
      pushToast("success", `Deal moved to ${deal.status.replace("_", " ")}.`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (isLoading) return <Skeleton className="h-56" />;
  if (isError || !data) return <ErrorState message="This deal could not be opened. It may have been removed or you may not have access." onRetry={() => void refetch()} />;

  const commission = data.estValue * (data.commissionPct / 100);
  const idx = STAGE_ORDER.indexOf(data.status);
  const nextStage = idx >= 0 && idx < STAGE_ORDER.length - 1 ? STAGE_ORDER[idx + 1] : null;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <div><Link to="/transporter/deals" className="inline-flex min-h-9 items-center rounded-control px-2 text-[13px] font-medium text-primary hover:bg-primary-subtle">← Deals</Link></div>
      <ScreenHeader eyebrow="DEAL DETAILS" title={`${data.buyerName} × ${data.sellerName}`} description="Track the introduction, negotiation and linked order in one shared deal record." />
      <Card className="space-y-3">
        <div className="flex items-center justify-between"><span className="text-body">Status</span><StatusBadge tone="active">{data.status.replace("_", " ")}</StatusBadge></div>
        <div className="flex items-center justify-between"><span className="text-body">Estimated value</span><span className="font-medium">{money(data.estValue, data.currency)}</span></div>
        <div className="flex items-center justify-between"><span className="text-body">Commission</span><span className="font-medium">{data.commissionPct}% ({money(commission, data.currency)})</span></div>
        <div className="flex items-center justify-between"><span className="text-body">Linked order</span><span>{data.orderId ?? "Not placed yet"}</span></div>
      </Card>
      {nextStage && NEXT_LABEL[data.status] && (
        <Button loading={advance.isPending} onClick={() => advance.mutate(nextStage)}>{NEXT_LABEL[data.status]}</Button>
      )}
      {data.status === "completed" && <p className="text-[13px] text-success">Deal closed — commission recorded.</p>}

      {data.orderId && <CheckInControl orderId={data.orderId} />}
      {data.orderId
        ? <CallLogger orderId={data.orderId} counterpartyId={data.buyerId} />
        : <CallLogger dealId={data.id} counterpartyId={data.buyerId} />}

      <CommunicationTimeline dealId={data.id} />
    </div>
  );
}
