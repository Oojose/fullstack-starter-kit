import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { transportersRepository } from "@/lib/repositories";
import type { TransporterLookup } from "@/lib/repositories/transporters";
import { pushToast } from "@/lib/toast-store";
import { transporterBadge } from "./helpers";

const inputCls = "w-full rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]";

/** A private address book of existing TES transporters. Off-platform managed accounts and automatic payouts are deliberately not enabled. */
export function MyTransportersPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["my-transporters"], queryFn: () => transportersRepository.mine() });
  const [nickname, setNickname] = useState("");
  const [phone, setPhone] = useState("");
  const [found, setFound] = useState<TransporterLookup | null>(null);

  const lookup = useMutation({
    mutationFn: () => transportersRepository.find(phone),
    onSuccess: setFound,
    onError: (e: Error) => { setFound(null); pushToast("error", e.message); },
  });
  const add = useMutation({
    mutationFn: async () => {
      if (!found?.onApp || found.alreadyKnown) throw new Error("Find an existing TES transporter first.");
      await transportersRepository.add({ agentId: found.agentId, nickname: nickname.trim() || undefined });
    },
    onSuccess: () => {
      const person = found?.name ?? "Transporter";
      qc.invalidateQueries({ queryKey: ["my-transporters"] });
      pushToast("success", `${person} was added to your list.`);
      setNickname("");
      setPhone("");
      setFound(null);
      lookup.reset();
    },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => transportersRepository.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["my-transporters"] }),
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <div className="max-w-3xl space-y-5">
      <ScreenHeader eyebrow="TRANSPORTER NETWORK" title="My transporters" description="A private address book for the TES transporters you already trust." />
      <p className="text-[13.5px] text-body">Choose a saved transporter when an order or sourcing request needs delivery. They confirm jobs in TES and manage their own payout details. Adding off-platform accounts and automatic bank payouts are not enabled.</p>

      <Card className="space-y-3">
        <h2>Add a transporter</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="tr-phone" className="mb-1 block text-[13px] font-medium">Verified phone number</label>
            <input id="tr-phone" type="tel" className={inputCls} value={phone} onChange={(e) => { setPhone(e.target.value); setFound(null); lookup.reset(); }} onBlur={() => phone.trim().length >= 8 && lookup.mutate()} placeholder="0803 123 4567" autoComplete="off" />
          </div>
          <div>
            <label htmlFor="tr-name" className="mb-1 block text-[13px] font-medium">Your nickname (optional)</label>
            <input id="tr-name" className={inputCls} value={nickname} maxLength={60} onChange={(e) => setNickname(e.target.value)} placeholder="e.g. My regular rider" autoComplete="off" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" loading={lookup.isPending} disabled={phone.trim().length < 8} onClick={() => lookup.mutate()}>Find on TES</Button>
          <Button loading={add.isPending} disabled={!found?.onApp || found.alreadyKnown} onClick={() => add.mutate()}>Add to my list</Button>
        </div>
        {found && <p role="status" className="rounded-control bg-primary-subtle px-3 py-2 text-[13px]">{found.alreadyKnown ? `${found.name} is already on your list.` : `${found.name} is on TES and can be added. They manage their own payouts.`}</p>}
        {lookup.isSuccess && !found && <p role="status" className="rounded-control bg-canvas px-3 py-2 text-[13px]">No TES transporter matched that verified phone number. Ask them to create a TES transporter account first.</p>}
        <p className="text-[12.5px] text-body">Search uses an exact verified phone match, not a public directory. TES does not message the person or create an account for them.</p>
      </Card>

      <section aria-labelledby="tr-list" className="space-y-2">
        <h2 id="tr-list">Your list</h2>
        {list.isLoading ? <Skeleton className="h-24" /> : list.isError || !list.data ? <ErrorState message="Your transporters couldn't load." onRetry={() => list.refetch()} />
          : list.data.length === 0 ? <EmptyState icon={Truck} title="No transporters yet" description="Find an existing TES transporter above to add them to your private list." />
          : <ul className="space-y-2">{list.data.map((t) => {
              const b = transporterBadge(t);
              return (
                <li key={t.agentId}><Card className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0"><p className="text-[13.5px] font-medium">{t.name}{t.nickname ? <span className="font-normal text-body"> · {t.nickname}</span> : null}</p><p className="text-[12.5px] text-body">{t.phone ?? ""}</p><p className="text-[12.5px] text-body">{b.detail}</p></div>
                  <div className="flex items-center gap-2"><StatusBadge tone={b.tone}>{b.label}</StatusBadge><Button variant="ghost" loading={remove.isPending && remove.variables === t.agentId} onClick={() => remove.mutate(t.agentId)} aria-label={`Remove ${t.name} from my list`}>Remove</Button></div>
                </Card></li>
              );
            })}</ul>}
      </section>
    </div>
  );
}
