import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PackageSearch } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { pushToast } from "@/lib/toast-store";
import { useRealtimeOrders } from "@/lib/realtime/hooks";

function DeclineRow({ requestId, onDone }: { requestId: string; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const qc = useQueryClient();
  const decline = useMutation({
    mutationFn: () => ordersRepository.decline(requestId, reason),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["requests"] }); pushToast("info", "Request declined."); onDone(); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-2">
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-label="Reason for declining" maxLength={500}
        placeholder="Reason for declining (required)"
        className="min-w-[200px] flex-1 rounded-control border border-border px-2.5 py-1.5 text-[13px]"
      />
      <Button variant="destructive" loading={decline.isPending} disabled={decline.isPending || reason.trim().length < 5} onClick={() => decline.mutate()}>Confirm decline</Button>
      <Button variant="ghost" onClick={onDone}>Cancel</Button>
    </div>
  );
}

/** §"Command Model": accept/reject with explicit reasons when declining. */
export function SellerRequestsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [declining, setDeclining] = useState<string | null>(null);
  const [termsConfirmed, setTermsConfirmed] = useState<Record<string, boolean>>({});
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["requests"], queryFn: () => ordersRepository.listRequests() });
  useRealtimeOrders();

  const accept = useMutation({
    mutationFn: (id: string) => ordersRepository.accept(id, true),
    onSuccess: (order) => {
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      pushToast("success", `Accepted — ${order.itemSummary}. The buyer can now continue to the payment step for this order.`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <div className="space-y-5">
      {!embedded && <ScreenHeader eyebrow="SELLER WORKSPACE" title="Buyer requests" description="Review new orders, check the agreed details and accept or decline each request." />}
      {isLoading && <SkeletonRows />}
      {isError && <ErrorState message="Buyer requests could not load. No order has been accepted or declined." onRetry={() => void refetch()} />}
      {!isLoading && !isError && data && data.length === 0 && <EmptyState icon={PackageSearch} title="No open requests" description="New buyer requests will appear here." />}
      {!isLoading && !isError && data && data.length > 0 && (
        <div className="space-y-2">
          {data.map((r) => (
            <Card key={r.id} className="space-y-2 transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-subtle">
              <div className="mb-2 flex items-center justify-between">
                <p className="font-medium">{r.itemSummary}</p>
                <p className="font-medium">{money(r.total, r.currency)}</p>
              </div>
              <p className="mb-3 text-[13px] text-body">From {r.buyerName} · needed by {r.deliveryDeadline}</p>
              {declining === r.id ? (
                <DeclineRow requestId={r.id} onDone={() => setDeclining(null)} />
              ) : (
                <>
                  <label className="flex items-start gap-2 rounded-control border border-border p-3 text-[12.5px] text-body">
                    <input type="checkbox" checked={Boolean(termsConfirmed[r.id])} onChange={(e) => setTermsConfirmed((s) => ({ ...s, [r.id]: e.target.checked }))} className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>I confirm I can supply these exact goods/services and agree to the recorded quantity, specifications, price and delivery terms. I understand accepting this request does not mean payment has been made. Before checkout, TES must clearly disclose the approved payment method and when my proceeds become payable. I will not ask the buyer to transfer money outside the approved TES checkout. I agree to the seller marketplace terms and applicable refund, chargeback and dispute responsibilities.</span>
                  </label>
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => setDeclining(r.id)}>Decline</Button>
                    <Button loading={accept.isPending && accept.variables === r.id} disabled={!termsConfirmed[r.id] || accept.isPending} onClick={() => accept.mutate(r.id)}>Accept order and terms</Button>
                  </div>
                </>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
