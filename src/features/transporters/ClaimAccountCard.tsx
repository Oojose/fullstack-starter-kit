import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { transportersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";

/** For a transporter whose account was set up by someone else: prove it's yours by entering the last 4 digits of the account you're paid into. */
export function ClaimAccountCard() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["managed-state"], queryFn: () => transportersRepository.managedState() });
  const [last4, setLast4] = useState("");
  const claim = useMutation({
    mutationFn: () => transportersRepository.claim(last4),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["managed-state"] }); pushToast("success", "This account is yours now. You can manage your payouts and withdraw."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (!st.data?.managed || st.data.claimed) return null;
  return (
    <Card className="space-y-3 border-primary/40">
      <h2>Confirm this is your account</h2>
      <p className="text-[13px] text-body">Someone added you to TES so you could be paid for deliveries. {st.data.hasPayout ? "Enter the last 4 digits of the bank account you're paid into to take it over." : "There's no payout account on file yet, so you can take over the account straight away if nothing is waiting on it."}</p>
      {st.data.hasPayout && (
        <div><label htmlFor="claim-last4" className="mb-1 block text-[13px] font-medium">Last 4 digits of your account number</label>
          <input id="claim-last4" inputMode="numeric" maxLength={4} autoComplete="off" className="w-32 rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]" value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))} /></div>
      )}
      <Button loading={claim.isPending} disabled={st.data.hasPayout && last4.length !== 4} onClick={() => claim.mutate()}>Confirm my account</Button>
    </Card>
  );
}
