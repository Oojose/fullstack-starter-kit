import { useState } from "react";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { agentActivityRepository, type CheckinStatus } from "@/lib/repositories/activity";
import { pushToast } from "@/lib/toast-store";

const STEPS: { status: CheckinStatus; label: string }[] = [
  { status: "heading_to_seller", label: "Heading to seller" },
  { status: "at_seller", label: "At seller" },
  { status: "picked_up", label: "Picked up goods" },
  { status: "heading_to_buyer", label: "Heading to buyer" },
  { status: "at_buyer", label: "At buyer" },
];

/** Agent-side control for the activity trail the buyer/seller see (AgentActivityTrail). One
 *  tap posts a checkpoint — no continuous location tracking, matching what the schema stores. */
export function CheckInControl({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const { data: history } = useQuery({ queryKey: ["checkins", orderId], queryFn: () => agentActivityRepository.listForOrder(orderId) });
  const lastStatus = history?.[history.length - 1]?.status;

  const checkIn = useMutation({
    mutationFn: (status: CheckinStatus) => agentActivityRepository.checkIn(orderId, status, note.trim() || undefined),
    onSuccess: (checkin) => {
      qc.invalidateQueries({ queryKey: ["checkins", orderId] });
      setNote("");
      pushToast("success", `Checked in: ${checkin.status.replaceAll("_", " ")}.`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <Card className="space-y-3">
      <h2>Update status</h2>
      <p className="text-[12.5px] text-body">The buyer and seller can see every checkpoint you post here.</p>
      <div className="flex flex-wrap gap-2">
        {STEPS.map((s) => (
          <Button
            key={s.status} variant={lastStatus === s.status ? "primary" : "secondary"}
            loading={checkIn.isPending} onClick={() => checkIn.mutate(s.status)}
          >
            {s.label}
          </Button>
        ))}
        <Button variant="destructive" loading={checkIn.isPending} onClick={() => checkIn.mutate("issue")}>Report an issue</Button>
      </div>
      <input
        value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note for this check-in" maxLength={300} placeholder={'Optional note (e.g. "gate code needed")'}
        className="w-full rounded-control border border-border px-3 py-2 text-[13px]"
      />
    </Card>
  );
}
