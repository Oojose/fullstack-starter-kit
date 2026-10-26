import { useState } from "react";
import { Link, useNavigate } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { dealsRepository, sellersRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { isProductionMode } from "@/lib/app-mode";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import { PERSONAS } from "@/lib/demo/personas";
import { routeBase } from "@/app/nav";

/**
 * One page, three roles. What's asked for depends on who's logged in — a seller only needs
 * the buyer's email (they ARE the seller); a buyer only needs to pick a seller; a transporter needs
 * both, since they're introducing two people. See create-deal's Edge Function for the
 * server-side version of this same branching (which is the one that's actually enforced).
 */
export function ProposeDealPage() {
  const { role } = useRole();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: sellers } = useQuery({ queryKey: ["sellers"], queryFn: () => sellersRepository.list(), enabled: role !== "seller" });

  const [buyerEmail, setBuyerEmail] = useState("");
  const [sellerId, setSellerId] = useState("");
  const [itemSummary, setItemSummary] = useState("");
  const [estValue, setEstValue] = useState(100000);

  const submit = useMutation({
    mutationFn: () => dealsRepository.propose({ buyerEmail: buyerEmail || undefined, sellerId: sellerId || undefined, itemSummary, estimatedValue: estValue, currency: "NGN" }),
    onSuccess: (deal) => {
      qc.invalidateQueries({ queryKey: ["deals"] });
      pushToast("success", "Deal proposed — waiting on the other side to accept.");
      navigate(role === "agent" ? `/transporter/deals/${deal.id}` : `/${routeBase(role)}/home`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  const needsBuyerEmail = role === "seller" || role === "agent";
  const needsSellerPick = role === "buyer" || role === "agent";
  const canSubmit = itemSummary.trim() && estValue > 0 && (!needsBuyerEmail || buyerEmail.trim()) && (!needsSellerPick || sellerId);

  return (
    <div className="max-w-xl space-y-4">
      <div><Link to={`/${routeBase(role)}/home`} className="text-[13px] text-primary hover:underline">← Home</Link></div>
      <h1>Propose a deal</h1>

      <Card className="space-y-4">
        {needsBuyerEmail && (
          <div>
            {isProductionMode ? (
              <>
                <label className="mb-1 block text-[13px] font-medium" htmlFor="buyer">Buyer's email</label>
                <input id="buyer" value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} placeholder="buyer@company.com" className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
                <p className="mt-1 text-[12px] text-body">They need an existing TES buyer account — this doesn't send an invite.</p>
              </>
            ) : (
              <>
                <label className="mb-1 block text-[13px] font-medium" htmlFor="buyer">Buyer</label>
                <select id="buyer" value={buyerEmail} onChange={(e) => setBuyerEmail(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]">
                  <option value="" disabled>Choose a demo buyer…</option>
                  {PERSONAS.filter((p) => p.role === "buyer").map((p) => <option key={p.id} value={p.email}>{p.name}</option>)}
                </select>
              </>
            )}
          </div>
        )}

        {needsSellerPick && (
          <div>
            <label className="mb-1 block text-[13px] font-medium" htmlFor="seller">Seller</label>
            <select id="seller" value={sellerId} onChange={(e) => setSellerId(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]">
              <option value="" disabled>Choose a seller…</option>
              {(sellers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} — {s.country}</option>)}
            </select>
          </div>
        )}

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

        <Button className="w-full justify-center" loading={submit.isPending} disabled={!canSubmit} onClick={() => submit.mutate()}>
          Send proposal
        </Button>
        <p className="text-[12px] text-body">This opens a conversation with the other party right away, and locks in the terms once they accept — nothing moves until they do.</p>
      </Card>
    </div>
  );
}
