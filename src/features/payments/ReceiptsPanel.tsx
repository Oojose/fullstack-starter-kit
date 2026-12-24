import { useQuery } from "@tanstack/react-query";
import { Receipt } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { receiptsRepository, type ReceiptView } from "@/lib/repositories/receipts";
import { formatMinor, receiptLineAmount, receiptTotalLabel } from "@/shared/fees";

function ReceiptCard({ r }: { r: ReceiptView }) {
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div><h2>{r.itemSummary}</h2><p className="text-[12px] text-body">{r.receiptNo} · {new Date(r.issuedAt).toLocaleDateString("en-NG", { dateStyle: "medium" })}</p></div>
      </div>
      <dl className="divide-y divide-border text-[14px]">
        {r.lines.map((l) => (
          <div key={l.key} className="flex items-baseline justify-between gap-3 py-1.5">
            <dt>{l.label}{l.note && <span className="block text-[12px] text-body">{l.note}</span>}</dt>
            <dd className="font-medium tnum">{receiptLineAmount(l, r.currency)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 pt-2 font-semibold text-ink"><dt>{receiptTotalLabel(r.role, r.lines)}</dt><dd className="tnum">{formatMinor(r.totalMinor, r.currency)}</dd></div>
      </dl>
    </Card>
  );
}

/** Every receipt issued to the signed-in person when an order settled. The same receipt is emailed to them. */
export function ReceiptsPanel() {
  const q = useQuery({ queryKey: ["receipts"], queryFn: () => receiptsRepository.list(), staleTime: 60_000 });
  if (q.isPending) return <div className="space-y-3" aria-busy="true">{[0, 1].map((i) => <Skeleton key={i} className="h-40" />)}</div>;
  if (q.isError) return <ErrorState message="We couldn't load your receipts. Check your connection and try again." onRetry={() => q.refetch()} />;
  if (q.data.length === 0) return <EmptyState icon={Receipt} title="No receipts yet" description="When an order or sourcing request is settled, an itemised receipt appears here and is emailed to you." />;
  return <ul className="space-y-3">{q.data.map((r) => <li key={r.id}><ReceiptCard r={r} /></li>)}</ul>;
}
