import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Truck, MessageCircle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { transportersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { transporterBadge } from "./helpers";

const inputCls = "w-full rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]";

/** "My transporters": the people you trust to deliver. On TES or not — if they aren't, TES sets up an account for them from a name and phone number. */
export function MyTransportersPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["my-transporters"], queryFn: () => transportersRepository.mine() });
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [found, setFound] = useState<{ name: string; onApp: boolean; alreadyKnown: boolean } | null>(null);
  const [invite, setInvite] = useState<string | null>(null);

  const lookup = useMutation({ mutationFn: () => transportersRepository.find(phone), onSuccess: (r) => setFound(r ? { name: r.name, onApp: r.onApp, alreadyKnown: r.alreadyKnown } : null), onError: (e: Error) => pushToast("error", e.message) });
  const add = useMutation({
    mutationFn: () => transportersRepository.add({ name, phone }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["my-transporters"] });
      pushToast("success", r.created ? `${r.name} was added. They now have a TES account.` : `${r.name} was added to your list.`);
      setInvite(r.inviteLink); setName(""); setPhone(""); setFound(null);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const remove = useMutation({ mutationFn: (id: string) => transportersRepository.remove(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["my-transporters"] }), onError: (e: Error) => pushToast("error", e.message) });

  return (
    <div className="max-w-3xl space-y-5">
      <h1>My transporters</h1>
      <p className="text-[13.5px] text-body">Add the riders and drivers you already trust. Choose them for any order. They don't need to be on TES: add a name and phone number and TES sets up their account, pays them automatically after the buyer confirms receipt, and invites them to take over their account whenever they like.</p>

      <Card className="space-y-3">
        <h2>Add a transporter</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="tr-name" className="mb-1 block text-[13px] font-medium">Name</label><input id="tr-name" className={inputCls} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="As on their bank account" autoComplete="off" /></div>
          <div><label htmlFor="tr-phone" className="mb-1 block text-[13px] font-medium">Phone number</label><input id="tr-phone" type="tel" className={inputCls} value={phone} onChange={(e) => { setPhone(e.target.value); setFound(null); }} onBlur={() => phone.trim().length >= 8 && lookup.mutate()} placeholder="0803 123 4567" autoComplete="off" /></div>
        </div>
        {found && <p role="status" className="rounded-control bg-primary-subtle px-3 py-2 text-[13px]">{found.alreadyKnown ? `${found.name} is already on your list.` : found.onApp ? `${found.name} is already on TES. Adding them will let you choose them for orders; they'll confirm each job in the app.` : `${found.name} was added by someone on TES before. Adding them uses their existing account.`}</p>}
        <p className="text-[12.5px] text-body">Only add people who know you're adding them. TES never messages them by itself; you can send them an invite from your own WhatsApp.</p>
        <Button loading={add.isPending} disabled={name.trim().length < 2 || phone.trim().length < 8 || found?.alreadyKnown} onClick={() => add.mutate()}>Add to my list</Button>
        {invite && <p className="text-[13px]"><a href={invite} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"><MessageCircle className="h-4 w-4" aria-hidden />Invite them on WhatsApp</a></p>}
      </Card>

      <section aria-labelledby="tr-list" className="space-y-2">
        <h2 id="tr-list">Your list</h2>
        {list.isLoading ? <Skeleton className="h-24" /> : list.isError || !list.data ? <ErrorState message="Your transporters couldn't load." onRetry={() => list.refetch()} />
          : list.data.length === 0 ? <EmptyState icon={Truck} title="No transporters yet" description="Add someone above. You can then choose them when an order is ready to ship." />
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
