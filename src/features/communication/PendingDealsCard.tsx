import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@/lib/router-compat";
import { Handshake } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { dealsRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import { routeBase } from "@/app/nav";

/** docs/JOURNEYS.md Stage 2: deals proposed to this buyer/seller that still need THEIR
 *  acceptance (not the counterparty's). Shown on Home so it's impossible to miss. */
export function PendingDealsCard() {
  const { role } = useRole();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data } = useQuery({ queryKey: ["deals"], queryFn: () => dealsRepository.listForUser() });

  const accept = useMutation({
    mutationFn: (dealId: string) => dealsRepository.acceptTerms(dealId),
    onSuccess: ({ order }) => {
      if (!role) return;
      qc.invalidateQueries({ queryKey: ["deals"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      if (order) { pushToast("success", "Deal agreed — order created."); navigate(`/${routeBase(role)}/orders/${order.id}`); }
      else pushToast("success", "Accepted — waiting on the other party.");
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  const pending = (data ?? []).filter((d) => {
    if (d.status !== "prospecting") return false;
    if (role === "buyer") return !d.buyerAcceptedAt;
    if (role === "seller") return !d.sellerAcceptedAt;
    return false;
  });
  if (!role || pending.length === 0) return null;

  return (
    <Card className="space-y-2.5 border-primary/20">
      <div className="flex items-center gap-2"><Handshake className="h-4 w-4 text-primary" /><h2 className="m-0">Deals awaiting your review</h2></div>
      {pending.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border p-2.5">
          <div>
            <p className="text-[13.5px] font-medium">{d.itemSummary ?? `${d.buyerName} × ${d.sellerName}`}</p>
            <p className="text-[12px] text-body">{money(d.estValue, d.currency)}{role === "buyer" ? ` from ${d.sellerName}` : ` with ${d.buyerName}`}</p>
          </div>
          <div className="flex gap-2">
            <Link to={`/${routeBase(role)}/inbox`}><Button variant="ghost">Details</Button></Link>
            <Button loading={accept.isPending} onClick={() => accept.mutate(d.id)}>Accept</Button>
          </div>
        </div>
      ))}
    </Card>
  );
}
