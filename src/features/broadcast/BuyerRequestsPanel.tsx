import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Radio } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Link, useNavigate } from "@/lib/router-compat";
import { broadcastsRepository, type MyBroadcast } from "@/lib/repositories/broadcasts";
import { categoryLabel } from "@/shared/catalog";
import { money } from "@/lib/format";
import { pushToast } from "@/lib/toast-store";
import { useCountdown } from "./useCountdown";

function Row({ b, onCancel, cancelling }: { b: MyBroadcast; onCancel: () => void; cancelling: boolean }) {
  const left = useCountdown(b.expiresAt, b.status === "open");
  const sourcerHref = `/buyer/sourcing/new?from=${b.id}&category=${encodeURIComponent(b.category)}&product=${encodeURIComponent(b.itemSummary)}&qty=${b.quantity}&budget=${Math.round(b.quantity * (b.claimedUnitPrice ?? b.maxUnitPrice))}&sourcer=${b.claimedBy ?? ""}`;
  return (
    <li><Card className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-medium">{b.itemSummary}</p>
          <p className="text-[12.5px] text-body">{b.quantity}{b.unit ? ` ${b.unit}` : ""} · up to {money(b.maxUnitPrice, b.currency)} each · {b.city} · {categoryLabel(b.category)}</p>
        </div>
        {b.status === "open" && <StatusBadge tone="pending">Open · {left.label} left</StatusBadge>}
        {b.status === "claimed" && <StatusBadge tone="success">{b.claimedRole === "sourcer" ? "A Sourcer will take it" : "Accepted"}</StatusBadge>}
        {b.status === "expired" && <StatusBadge tone="neutral">Nobody took it</StatusBadge>}
        {b.status === "cancelled" && <StatusBadge tone="neutral">Cancelled</StatusBadge>}
      </div>
      {b.status === "open" && <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[12.5px] text-body" role="status">Sent to {b.recipients} {b.recipients === 1 ? "person" : "people"}. You'll be notified the moment someone accepts.</p><Button variant="secondary" loading={cancelling} onClick={onCancel}>Cancel request</Button></div>}
      {b.status === "claimed" && b.claimedRole === "seller" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px]"><b>{b.claimedName ?? "A seller"}</b> accepted at {money(b.claimedUnitPrice ?? b.maxUnitPrice, b.currency)} each. Pay to start the order.</p>
          {b.orderId && <Link to={`/buyer/orders/${b.orderId}`} className="inline-flex min-h-10 items-center rounded-control bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-primary-hover">Pay now</Link>}
        </div>
      )}
      {b.status === "claimed" && b.claimedRole === "sourcer" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px]"><b>{b.claimedName ?? "A Sourcer"}</b> can find this. Confirm the request to reserve your budget and begin.</p>
          <Link to={sourcerHref} className="inline-flex min-h-10 items-center rounded-control bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-primary-hover">Continue with this Sourcer</Link>
        </div>
      )}
      {b.status === "expired" && <p className="text-[12.5px] text-body">{b.recipients === 0 ? "No sellers are registered for this in your area yet." : `None of the ${b.recipients} responded in time.`} <Link to="/buyer/orders/new" className="text-primary hover:underline">Send it again</Link> or <Link to="/buyer/sellers" className="text-primary hover:underline">pick a seller</Link>.</p>}
    </Card></li>
  );
}

/** The buyer's own broadcast requests: still open, who took them, what to do next. */
export function BuyerRequestsPanel() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["my-broadcasts"], queryFn: () => broadcastsRepository.mine(), refetchInterval: 8000 });
  const cancel = useMutation({
    mutationFn: (id: string) => broadcastsRepository.cancel(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-broadcasts"] }); pushToast("success", "Request cancelled."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (q.isLoading) return <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (q.isError || !q.data) return <ErrorState message="Your requests couldn't load." onRetry={() => q.refetch()} />;
  if (q.data.length === 0) return <EmptyState icon={Radio} title="No requests yet" description="Tell TES what you need and sellers near you are notified at once." actionLabel="New order" onAction={() => navigate("/buyer/orders/new")} />;
  return <ul className="space-y-2">{q.data.map((b) => <Row key={b.id} b={b} onCancel={() => cancel.mutate(b.id)} cancelling={cancel.isPending && cancel.variables === b.id} />)}</ul>;
}
