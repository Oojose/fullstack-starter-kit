import { useQuery } from "@tanstack/react-query";
import { Link } from "@/lib/router-compat";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/Skeleton";
import { dealsRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { ErrorState } from "@/components/ui/ErrorState";

/** Agent Home: what needs action across every deal they're brokering, and this period's commission. */
export function AgentHomePage() {
  const { data, isLoading, refetch } = useQuery({ queryKey: ["deals"], queryFn: () => dealsRepository.listForAgent() });

  if (isLoading) return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (!data) return <ErrorState message="Your deals couldn't load." onRetry={() => void refetch()} />;

  const active = data.filter((d) => d.status !== "completed" && d.status !== "fell_through");
  const commissionEarned = data.filter((d) => d.status === "completed").reduce((s, d) => s + d.estValue * (d.commissionPct / 100), 0);

  return (
    <div className="space-y-6">
      <h1>Overview</h1>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><p className="text-meta uppercase text-body">Active deals</p><p className="text-[26px] font-semibold">{active.length}</p></Card>
        <Card><p className="text-meta uppercase text-body">Pipeline value</p><p className="text-[26px] font-semibold">{money(active.reduce((s, d) => s + d.estValue, 0), "NGN")}</p></Card>
        <Card><p className="text-meta uppercase text-body">Commission earned</p><p className="text-[26px] font-semibold">{money(commissionEarned, "NGN")}</p></Card>
        <Card><p className="text-meta uppercase text-body">Negotiating</p><p className="text-[26px] font-semibold">{active.filter((d) => d.status === "negotiating").length}</p></Card>
      </section>

      <section>
        <h2 className="mb-2">Deals needing attention</h2>
        <div className="space-y-2">
          {active.map((d) => (
            <Link key={d.id} to={`/transporter/deals/${d.id}`}>
              <Card className="flex flex-wrap items-center justify-between gap-2 hover:bg-canvas">
                <div>
                  <p className="text-[13.5px] font-medium">{d.buyerName} × {d.sellerName}</p>
                  <p className="text-[12.5px] text-body">{money(d.estValue, d.currency)} · {d.commissionPct}% commission</p>
                </div>
                <StatusBadge tone={d.status === "negotiating" ? "pending" : "active"}>{d.status.replace("_", " ")}</StatusBadge>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
