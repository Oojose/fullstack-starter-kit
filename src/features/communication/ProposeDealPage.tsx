import { useState } from "react";
import { useDraftState, useClearDrafts } from "@/lib/useDraft";
import { useIdempotencyKey } from "@/lib/useIdempotencyKey";
import { ServiceChargeNotice } from "@/components/ui/ServiceChargeNotice";
import { Link, useNavigate } from "@/lib/router-compat";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { dealsRepository, type PartyMatch } from "@/lib/repositories";
import { PartyFinder } from "@/components/ui/PartyFinder";
import { useRole } from "@/app/RoleContext";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import { routeBase } from "@/app/nav";
import { InAppNotice } from "@/components/ui/InAppNotice";

/**
 * One page, three roles. What's asked for depends on who's logged in — a seller only needs
 * to find the buyer (they ARE the seller); a buyer only needs to find a seller; a transporter needs
 * both, since they're introducing two people. People are found by exact phone number or username, never from a list. See create-deal's Edge Function for the
 * server-side version of this same branching (which is the one that's actually enforced).
 */
export function ProposeDealPage() {
  const { role } = useRole();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [buyer, setBuyer] = useState<PartyMatch | null>(null);
  const [seller, setSeller] = useState<PartyMatch | null>(null);
  const [itemSummary, setItemSummary] = useDraftState("deal.item", "");
  const [estValue, setEstValue] = useDraftState("deal.value", 100000);
  const clearDraft = useClearDrafts("deal.");

  const key = useIdempotencyKey();
  const submit = useMutation({
    mutationFn: () => dealsRepository.propose({ buyerId: buyer?.id, sellerId: seller?.id, itemSummary, estimatedValue: estValue, currency: "NGN" }, key.current()),
    onSuccess: (deal) => {
      if (!role) return;
      key.renew(); clearDraft();
      qc.invalidateQueries({ queryKey: ["deals"] });
      pushToast("success", "Deal proposed — waiting on the other side to accept.");
      navigate(role === "agent" ? `/transporter/deals/${deal.id}` : `/${routeBase(role)}/home`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  const needsBuyerPick = role === "seller" || role === "agent";
  const needsSellerPick = role === "buyer" || role === "agent";
  const canSubmit = itemSummary.trim() && estValue > 0 && (!needsBuyerPick || buyer) && (!needsSellerPick || seller);

  if (!role) return null;

  return (
    <div className="max-w-xl space-y-4">
      <div><Link to={`/${routeBase(role)}/home`} className="text-[13px] text-primary hover:underline">← Home</Link></div>
      <h1>Propose a deal</h1>
      <InAppNotice compact />

      <Card className="space-y-4">
        {needsBuyerPick && <PartyFinder role="buyer" selected={buyer} onSelect={setBuyer} />}
        {needsSellerPick && <PartyFinder role="seller" selected={seller} onSelect={setSeller} />}

        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="item">What's this deal for?</label>
          <input id="item" value={itemSummary} onChange={(e) => setItemSummary(e.target.value)} placeholder="e.g. 200kg frozen fish, weekly" className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>

        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="value">Agreed value (NGN)</label>
          <input id="value" type="number" min={1} value={estValue} onChange={(e) => setEstValue(Number(e.target.value))} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>

        <div className="rounded-control bg-canvas p-3 text-[13.5px]">
          <div className="flex justify-between"><span className="text-body">Deal value</span><span className="font-semibold">{money(estValue || 0, "NGN")}</span></div>
        </div>
        <ServiceChargeNotice />

        <Button className="w-full justify-center" loading={submit.isPending} disabled={!canSubmit} onClick={() => submit.mutate()}>
          Send proposal
        </Button>
        <p className="text-[12px] text-body">This opens a conversation with the other party right away, and locks in the terms once they accept — nothing moves until they do.</p>
      </Card>
    </div>
  );
}
