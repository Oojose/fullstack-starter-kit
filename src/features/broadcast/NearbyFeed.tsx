import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Radio } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Link } from "@/lib/router-compat";
import { useRole } from "@/app/RoleContext";
import { broadcastsRepository, type FeedItem } from "@/lib/repositories/broadcasts";
import { categoryLabel } from "@/shared/catalog";
import { money } from "@/lib/format";
import { pushToast } from "@/lib/toast-store";
import { friendlyClaimError, priceProblem } from "./helpers";
import { useCountdown } from "./useCountdown";

function OpenCard({ item, onClaim, claiming }: { item: FeedItem; onClaim: (price: number | undefined) => void; claiming: boolean }) {
  const left = useCountdown(item.expiresAt);
  const [price, setPrice] = useState("");
  const isSeller = item.role === "seller";
  const p = price === "" ? item.maxUnitPrice : Number(price);
  const problem = priceProblem(p, item.maxUnitPrice);
  const closed = left.seconds <= 0;
  return (
    <li><Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold">{item.itemSummary}</p>
          <p className="text-[12.5px] text-body">{item.quantity}{item.unit ? ` ${item.unit}` : ""} · {item.city}{item.state ? `, ${item.state}` : ""} · {categoryLabel(item.category)}</p>
        </div>
        <StatusBadge tone={left.seconds < 120 ? "warning" : "pending"}>{closed ? "Closed" : `${left.label} left`}</StatusBadge>
      </div>
      {item.details && <p className="text-[13px] text-body">{item.details}</p>}
      <p className="text-[13px]">Buyer will pay up to <b>{money(item.maxUnitPrice, item.currency)}</b> each · up to <b>{money(item.maxUnitPrice * item.quantity, item.currency)}</b> in total</p>
      <div className="flex flex-wrap items-end gap-2">
        {isSeller && (
          <div>
            <label htmlFor={`price-${item.broadcastId}`} className="mb-1 block text-[12.5px] font-medium">Your price each (optional, at most {item.maxUnitPrice})</label>
            <input id={`price-${item.broadcastId}`} type="number" min={1} inputMode="decimal" placeholder={String(item.maxUnitPrice)} value={price} onChange={(e) => setPrice(e.target.value)} className="w-40 rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]" aria-invalid={!!problem} />
          </div>
        )}
        <Button loading={claiming} disabled={closed || !!problem} onClick={() => onClaim(isSeller && price !== "" ? p : undefined)}>{isSeller ? "Accept this order" : "I can find this"}</Button>
      </div>
      {problem && <p role="alert" className="text-[12px] text-danger">{problem}</p>}
      <p className="text-[12px] text-body">First to accept gets it. {isSeller ? "Accepting creates the order; the buyer then pays into escrow." : "The buyer then confirms and reserves the budget."}</p>
    </Card></li>
  );
}

function ResultRow({ item }: { item: FeedItem }) {
  const won = item.outcome === "claimed";
  return (
    <li><Card className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0"><p className="truncate text-[13.5px] font-medium">{item.itemSummary}</p><p className="text-[12.5px] text-body">{item.quantity}{item.unit ? ` ${item.unit}` : ""} · {item.city}</p></div>
      {won ? (
        <div className="flex items-center gap-2"><StatusBadge tone="success">You got it{item.claimedUnitPrice ? ` · ${money(item.claimedUnitPrice, item.currency)} each` : ""}</StatusBadge>{item.orderId && <Link to={`/seller/orders/${item.orderId}`} className="text-[13px] font-medium text-primary hover:underline">Open order →</Link>}</div>
      ) : <StatusBadge tone="neutral">{item.status === "expired" ? "Closed — nobody took it" : item.status === "cancelled" ? "Cancelled by the buyer" : "Taken by someone else"}</StatusBadge>}
    </Card></li>
  );
}

/** Requests sent to you as a seller or Sourcer. Polls every few seconds, so a new one shows up while you watch; accept is first-come, first-served. */
export function NearbyFeed() {
  const qc = useQueryClient();
  const { role } = useRole();
  const q = useQuery({ queryKey: ["broadcast-feed", role], queryFn: () => broadcastsRepository.feed(), refetchInterval: 5000, refetchOnWindowFocus: true });
  const claim = useMutation({
    mutationFn: (v: { id: string; price?: number }) => broadcastsRepository.claim(v.id, v.price),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["broadcast-feed"] }); qc.invalidateQueries({ queryKey: ["orders"] }); qc.invalidateQueries({ queryKey: ["requests"] });
      pushToast("success", r.role === "seller" ? "You got it! The buyer has been asked to pay. You'll be notified when they do." : "You got it! The buyer will confirm the request with you.");
    },
    onError: (e: Error) => { qc.invalidateQueries({ queryKey: ["broadcast-feed"] }); pushToast("error", friendlyClaimError(e.message)); },
  });
  if (q.isLoading) return <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-32" />)}</div>;
  if (q.isError || !q.data) return <ErrorState message="Nearby requests couldn't load." onRetry={() => q.refetch()} />;
  const open = q.data.filter((i) => i.status === "open" && i.outcome === "notified");
  const recent = q.data.filter((i) => !(i.status === "open" && i.outcome === "notified"));
  return (
    <div className="space-y-5">
      <section aria-labelledby="nb-open" className="space-y-2">
        <h2 id="nb-open">Open now{open.length > 0 && <span className="ml-2 text-[13px] font-medium text-primary">{open.length}</span>}</h2>
        <p className="sr-only" aria-live="polite">{open.length} open requests</p>
        {open.length === 0
          ? <EmptyState icon={Radio} title="Nothing open right now" description="Requests from buyers in your area that match what you sell appear here the moment they're sent, and you're notified too. Keep your categories and pickup point up to date in Settings." />
          : <ul className="space-y-2">{open.map((i) => <OpenCard key={`${i.broadcastId}-${i.role}`} item={i} claiming={claim.isPending && claim.variables?.id === i.broadcastId} onClaim={(price) => claim.mutate({ id: i.broadcastId, price })} />)}</ul>}
      </section>
      {recent.length > 0 && (
        <section aria-labelledby="nb-recent" className="space-y-2">
          <h2 id="nb-recent">Recent</h2>
          <ul className="space-y-2">{recent.map((i) => <ResultRow key={`${i.broadcastId}-${i.role}`} item={i} />)}</ul>
        </section>
      )}
    </div>
  );
}

/** Standalone page for roles without an Orders hub (Sourcer). */
export function NearbyRequestsPage() {
  return <div className="space-y-4"><h1>Nearby requests</h1><NearbyFeed /></div>;
}
