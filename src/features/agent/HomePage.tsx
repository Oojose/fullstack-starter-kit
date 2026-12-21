import { useQuery } from "@tanstack/react-query";
import { Link } from "@/lib/router-compat";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SkeletonCards } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { dealsRepository, deliveryRepository, ordersRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { AttentionList, QuickActions, Stat, WorkspaceIntro } from "@/features/home/HomeParts";
import { isOpen, needsMyAction, nextStep } from "@/features/home/nextStep";

/**
 * Transporter home. A transporter's main job is moving goods, so deliveries come first: new offers to accept, then jobs in progress
 * that need you. Brokered deals (if you do them) are below. (Was: deals only.)
 */
export function AgentHomePage() {
  const offers = useQuery({ queryKey: ["delivery-offers"], queryFn: () => deliveryRepository.listOffers() });
  const jobs = useQuery({ queryKey: ["orders", "agent"], queryFn: () => ordersRepository.listForAgent() });
  const deals = useQuery({ queryKey: ["deals"], queryFn: () => dealsRepository.listForAgent() });

  if (offers.isLoading || jobs.isLoading || deals.isLoading) return <SkeletonCards />;
  const offersData = offers.data ?? [];
  const jobsData = jobs.data ?? [];
  const dealsData = deals.data ?? [];
  const hasPartialError = offers.isError || jobs.isError || deals.isError;

  const activeJobs = jobsData.filter(isOpen);
  const mine = activeJobs.filter((o) => needsMyAction(o, "agent"));
  const activeDeals = dealsData.filter((d) => d.status !== "completed" && d.status !== "fell_through");
  const commissionEarned = dealsData.filter((d) => d.status === "completed").reduce((s, d) => s + d.estValue * (d.commissionPct / 100), 0);
  const offerRows = offersData.map((o) => ({ id: o.orderId, title: o.itemSummary, subtitle: `${o.pickupCity ?? "Pickup"} → ${o.deliveryCity ?? "Delivery"}${o.deliveryFee != null ? ` · ${money(o.deliveryFee, "NGN")}` : ""}`, step: { needsYou: true, tone: "action" as const, label: "New delivery offer" }, href: "/transporter/deliveries" }));

  return (
    <div className="space-y-6">
      <WorkspaceIntro eyebrow="TRANSPORTER WORKSPACE" title="Every delivery, under control." description="See new delivery offers, manage active jobs and keep your work moving from pickup to handover." />
      <QuickActions actions={[{ label: "Deliveries", href: "/transporter/deliveries", primary: true }, { label: "Propose a deal", href: "/transporter/deals/new" }, { label: "Request a Sourcer", href: "/transporter/sourcing/new" }]} />

      {hasPartialError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning-subtle px-3 py-2.5 text-[12.5px] text-ink"><span>Some delivery or deal information could not be loaded. Available work is still shown.</span><button type="button" onClick={() => { void offers.refetch(); void jobs.refetch(); void deals.refetch(); }} className="min-h-9 rounded-full px-3 font-semibold text-primary hover:bg-primary-subtle">Retry</button></div>}
      <AttentionList title="Needs you" empty="No delivery needs you right now. New offers appear here the moment they match you."
        rows={[...offerRows, ...mine.map((o) => ({ id: o.id, title: o.itemSummary, subtitle: o.deliveryCity ? `To ${o.deliveryCity}` : undefined, step: nextStep(o, "agent"), href: `/transporter/orders/${o.id}` }))]} />

      <section aria-label="At a glance" className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
        <Stat label="New offers" value={offers.isError ? "—" : offersData.length} help="Waiting for your answer" />
        <Stat label="Deliveries in progress" value={jobs.isError ? "—" : activeJobs.length} help="Assigned to you, not yet delivered" />
        <Stat label="Active deals" value={deals.isError ? "—" : activeDeals.length} help="Brokered between a buyer and a seller" />
        <Stat label="Commission earned" value={deals.isError ? "—" : money(commissionEarned, "NGN")} help="From completed deals" />
      </section>

      {activeDeals.length > 0 && (
        <section aria-labelledby="deals-h" className="space-y-2">
          <div className="flex items-center justify-between"><h2 id="deals-h">Active deals</h2><Link to="/transporter/deals" className="text-[13px] font-medium text-primary hover:underline">All deals →</Link></div>
          <ul className="space-y-2">
            {activeDeals.slice(0, 5).map((d) => (
              <li key={d.id}>
                <Link to={`/transporter/deals/${d.id}`} className="block">
                  <Card className="flex flex-wrap items-center justify-between gap-2 hover:bg-canvas">
                    <div><p className="text-[13.5px] font-medium">{d.buyerName} × {d.sellerName}</p><p className="text-[12.5px] text-body">{money(d.estValue, d.currency)} · {d.commissionPct}% commission</p></div>
                    <StatusBadge tone={d.status === "negotiating" ? "pending" : "active"}>{d.status.replace("_", " ")}</StatusBadge>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
