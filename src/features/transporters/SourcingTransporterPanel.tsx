import { useState } from "react";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Link } from "@/lib/router-compat";
import { transportersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";

/** The Sourcer (or the client) names the transporter they know for this request. Recorded and visible to both; automatic payout for sourcing deliveries is not wired yet. */
export function SourcingTransporterPanel({ requestId }: { requestId: string }) {
  const qc = useQueryClient();
  const { role } = useRole();
  const current = useQuery({ queryKey: ["sourcing-transporter", requestId], queryFn: () => transportersRepository.sourcingTransporter(requestId) });
  const mine = useQuery({ queryKey: ["my-transporters"], queryFn: () => transportersRepository.mine() });
  const [pick, setPick] = useState("");
  const save = useMutation({
    mutationFn: () => transportersRepository.setSourcingTransporter(requestId, pick || null),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["sourcing-transporter", requestId] }); pushToast("success", "Transporter saved for this request."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (!role) return null;
  if (current.isLoading || mine.isLoading) return <Card className="space-y-3"><Skeleton className="h-5 w-32" /><Skeleton className="h-10 w-full" /></Card>;
  if (current.isError || mine.isError) return <ErrorState message="Transporter details could not load. No assignment has been changed." onRetry={() => { void current.refetch(); void mine.refetch(); }} />;
  const canPick = role === "sourcer" || role === "seller" || role === "buyer";
  return (
    <Card className="space-y-3">
      <h2>Transporter</h2>
      <p className="text-[13px] text-body">{current.data?.chosen ? <>Delivery by <b className="text-ink">{current.data.name}</b>{current.data.onApp ? "" : " (not on the app yet)"}.</> : "No transporter chosen yet."}</p>
      {canPick && mine.data && mine.data.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <div><label htmlFor="stp" className="mb-1 block text-[12.5px] font-medium">Choose from my list</label>
            <select id="stp" className="rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose…</option>{mine.data.map((t) => <option key={t.agentId} value={t.agentId}>{t.name}</option>)}</select></div>
          <Button loading={save.isPending} disabled={!pick} onClick={() => save.mutate()}>Save</Button>
        </div>
      )}
      {canPick && mine.data && mine.data.length === 0 && <p className="text-[13px] text-body">Your list is empty. <Link to={`/${routeBase(role)}/transporters`} className="text-primary hover:underline">Add a transporter</Link>.</p>}
    </Card>
  );
}
