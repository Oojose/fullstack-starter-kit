import { useParams, Link } from "@/lib/router-compat";
import { useQuery } from "@tanstack/react-query";
import { Store } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Button } from "@/components/ui/Button";
import { sellersRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";

export function SellersListPage() {
  const { role } = useRole();
  const { data, isLoading } = useQuery({ queryKey: ["sellers"], queryFn: () => sellersRepository.list() });

  return (
    <div className="space-y-4">
      <h1>Sellers</h1>
      {isLoading && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>}
      {data && data.length === 0 && <EmptyState icon={Store} title="No sellers yet" description="Verified sellers will appear here." />}
      {data && data.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((s) => (
            <Card key={s.id} className="flex h-full flex-col transition-shadow duration-local hover:shadow-md">
              <Link to={`/${routeBase(role)}/sellers/${s.id}`} className="flex-1">
                <div className="mb-2 flex items-start justify-between">
                  <p className="font-medium">{s.name}</p>
                  <StatusBadge tone={s.verificationStatus === "verified" ? "success" : "pending"}>{s.verificationStatus}</StatusBadge>
                </div>
                <p className="mb-3 text-[13px] text-body">{s.categories.join(" · ")} — {s.country}</p>
                <div className="flex justify-between text-[13px]"><span className="text-body">On-time rate</span><span className="font-medium">{s.onTimeRate > 0 ? `${Math.round(s.onTimeRate * 100)}%` : "No history yet"}</span></div>
                <div className="flex justify-between text-[13px]"><span className="text-body">Lead time</span><span className="font-medium">{s.leadTimeDays}d</span></div>
              </Link>
              {role === "buyer" && (
                <Link to={`/buyer/orders/new?seller=${s.id}`} className="mt-3">
                  <Button variant="secondary" className="w-full justify-center">Place order</Button>
                </Link>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function SellerProfilePage() {
  const { sellerId } = useParams();
  const { role } = useRole();
  const { data, isLoading } = useQuery({ queryKey: ["seller", sellerId], queryFn: () => sellersRepository.get(sellerId!) });

  if (isLoading) return <Skeleton className="h-56" />;
  if (!data) return <ErrorState message="Seller not found." />;

  return (
    <div className="max-w-2xl space-y-4">
      <div><Link to={`/${routeBase(role)}/sellers`} className="text-[13px] text-primary hover:underline">← Sellers</Link></div>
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
