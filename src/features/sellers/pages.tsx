import { useParams, Link } from "@/lib/router-compat";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/Button";
import { sellersRepository, type PartyMatch } from "@/lib/repositories";
import { PartyFinder } from "@/components/ui/PartyFinder";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";

/** Sellers are not listed. You find one by the exact phone number or username they gave you, then view their page or order from them. */
export function SellersListPage() {
  const { role } = useRole();
  const [found, setFound] = useState<PartyMatch | null>(null);
  if (!role) return null;
  return (
    <div className="max-w-xl space-y-4">
      <h1>Find a seller</h1>
      <Card className="space-y-4">
        <PartyFinder role="seller" label="Seller's phone number or username" selected={found} onSelect={setFound} />
        {found && (
          <div className="flex flex-col gap-2 sm:flex-row">
            {role === "buyer" && <Link to={`/buyer/orders/new?seller=${found.id}`} className="sm:flex-1"><Button className="w-full justify-center">Place order</Button></Link>}
            <Link to={`/${routeBase(role)}/sellers/${found.id}`} className="sm:flex-1"><Button variant={role === "buyer" ? "secondary" : "primary"} className="w-full justify-center">View seller</Button></Link>
          </div>
        )}
      </Card>
    </div>
  );
}

export function SellerProfilePage() {
  const { sellerId } = useParams();
  const { role } = useRole();
  const { data, isLoading } = useQuery({ queryKey: ["seller", sellerId], queryFn: () => sellersRepository.get(sellerId!) });

  if (isLoading) return <Skeleton className="h-56" />;
  if (!data) return <ErrorState message="Seller not found." />;
  if (!role) return null;

  return (
    <div className="max-w-2xl space-y-4">
      <div><Link to={`/${routeBase(role)}/sellers`} className="text-[13px] text-primary hover:underline">← Find a seller</Link></div>
      <h1>{data.name}</h1>
      <Card className="space-y-2">
        <p className="text-[13.5px] text-body">{data.categories.join(" · ")} — {data.country}</p>
        {/* These two start at 0 and are only ever set by TES operations (nothing computes them yet), so 0 means "not assessed", never "bad". */}
        {data.trustScore > 0 && <div className="flex justify-between text-[13.5px]"><span className="text-body">Trust score</span><span className="font-medium">{data.trustScore} / 100</span></div>}
        <div className="flex justify-between text-[13.5px]"><span className="text-body">On-time rate</span><span className="font-medium">{data.onTimeRate > 0 ? `${Math.round(data.onTimeRate * 100)}%` : "No history yet"}</span></div>
        <div className="flex justify-between text-[13.5px]"><span className="text-body">Lead time</span><span className="font-medium">{data.leadTimeDays} days</span></div>
      </Card>
      {role === "buyer" && (
        <Link to={`/buyer/orders/new?seller=${data.id}`}>
          <Button className="w-full justify-center sm:w-auto">Place order with {data.name}</Button>
        </Link>
      )}
    </div>
  );
}
