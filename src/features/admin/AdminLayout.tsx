import { NavLink, Outlet, Link, Navigate } from "@/lib/router-compat";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { clsx } from "clsx";
import { isProductionMode } from "@/lib/app-mode";
import { adminRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { ToastHost } from "@/app/ToastHost";
import { routeBase } from "@/app/nav";
import { Brand } from "@/components/ui/Brand";

const TABS = [
  { href: "/admin/overview", label: "Overview" },
  { href: "/admin/leaderboards", label: "Leaderboards" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/transactions", label: "Orders & requests" },
  { href: "/admin/finance", label: "Finance" },
  { href: "/admin/support", label: "Support desk" },
  { href: "/admin/cases", label: "Dispute workspace" },
  { href: "/admin/jury", label: "Community panels" },
  { href: "/admin/verification", label: "Verification" },
  { href: "/admin/delivery-alerts", label: "Delivery alerts" },
  { href: "/admin/countries", label: "Countries & payments" },
  { href: "/admin/staff", label: "Staff roles" },
  { href: "/admin/disputes", label: "Disputes (legacy)" },
  { href: "/admin/requests", label: "Privacy requests" },
  { href: "/admin/fees", label: "Delivery fees" },
  { href: "/admin/commission", label: "Commission" },
  { href: "/admin/dispatch", label: "Dispatch" },
  { href: "/admin/sourcers", label: "Sourcers" },
  { href: "/admin/sourcer-dispatch", label: "Sourcer dispatch" },
  { href: "/admin/forms", label: "Request forms" },
  { href: "/admin/audit", label: "Audit log" },
];

/** The separate back office renders only after database-validated administrator access. */

export function AdminLayout() {
  const { role } = useRole();
  const { data: isAdmin, isLoading, isError, refetch } = useQuery({ queryKey: ["is-admin"], queryFn: () => adminRepository.isAdmin() });
  if (!role) return <Navigate to={isProductionMode ? "/sign-in" : "/"} replace />;
  if (isLoading) return <div className="p-8"><Skeleton className="h-10 w-64" /></div>;
  if (isError) return <div className="p-8"><ErrorState message="Couldn't verify admin access." onRetry={() => refetch()} /></div>;
  if (!isAdmin) return <Navigate to={`/${routeBase(role)}/home`} replace />;

  return (
    <div className="min-h-screen bg-canvas pt-[env(safe-area-inset-top,0px)]">
      <header className="bg-navigation text-navigation-foreground">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Brand compact inverse /><span className="text-[15px] font-semibold">TES Back Office</span>
          <Link to={`/${routeBase(role)}/home`} className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 text-[13px] text-navigation-muted hover:bg-navigation-active"><ArrowLeft className="h-4 w-4" aria-hidden />Back to app</Link>
        </div>
        <nav aria-label="Admin" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          {TABS.map((t) => (
            <NavLink key={t.href} to={t.href} className={({ isActive }) => clsx("whitespace-nowrap border-b-2 px-3 py-2.5 text-[13.5px] font-medium", isActive ? "border-primary bg-navigation-active text-navigation-foreground" : "border-transparent text-navigation-muted hover:text-navigation-foreground")}>{t.label}</NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6"><Outlet /></main>
      <ToastHost />
    </div>
  );
}
