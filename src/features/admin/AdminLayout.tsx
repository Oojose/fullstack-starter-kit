import { NavLink, Outlet, Link, Navigate, useLocation } from "@/lib/router-compat";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { clsx } from "clsx";
import { adminRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { ToastHost } from "@/app/ToastHost";
import { Brand } from "@/components/ui/Brand";
import { routeBase } from "@/app/nav";
import { AdminMfaGate } from "@/features/security/AdminMfaGate";

const TABS = [
  { href: "/admin/overview", label: "Overview" },
  { href: "/admin/leaderboards", label: "Leaderboards" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/transactions", label: "Orders & requests" },
  { href: "/admin/finance", label: "Finance" },
  { href: "/admin/deposits", label: "Deposit review" },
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

/** Admin is a capability on an existing account, not a fourth role/tenant — so it lives outside the
 *  role shells. Platform administrators see all tabs; staff see only the tabs allowed by their assigned duty. */
const STANDALONE = typeof window !== "undefined" && (window as unknown as { __TES_ADMIN_ONLY__?: boolean }).__TES_ADMIN_ONLY__ === true;

const STAFF_TAB_ROLES: Record<string, string[]> = {
  "/admin/support": ["support_agent", "support_lead"],
  "/admin/cases": ["dispute_mediator"],
  "/admin/deposits": ["finance_operator"],
  "/admin/verification": ["verification_reviewer"],
  "/admin/jury": ["jury_coordinator"],
  "/admin/delivery-alerts": ["logistics_operator"],
};

export function AdminLayout() {
  const { role } = useRole();
  const { pathname } = useLocation();
  const { data: access, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-access"], queryFn: () => adminRepository.access() });
  if (!role) return <Navigate to="/sign-in" replace />;
  if (isLoading) return <div className="p-8"><Skeleton className="h-10 w-64" /></div>;
  if (isError || !access) return <div className="p-8"><ErrorState message="Couldn't verify back-office access." onRetry={() => refetch()} /></div>;

  const isPlatformAdmin = access.isPlatformAdmin;
  const staffRoles = access.staffRoles;
  const allowedTabs = isPlatformAdmin ? TABS : TABS.filter((tab) => (STAFF_TAB_ROLES[tab.href] ?? []).some((r) => staffRoles.includes(r)));
  if (!isPlatformAdmin && allowedTabs.length === 0) return <Navigate to={STANDALONE ? "/sign-in" : "/" + routeBase(role) + "/home"} replace />;
  const firstAllowed = allowedTabs[0]!.href;
  const currentAllowed = allowedTabs.some((tab) => pathname === tab.href || pathname.startsWith(tab.href + "/"));
  if (!isPlatformAdmin && !currentAllowed) return <Navigate to={firstAllowed} replace />;

  return (
    <AdminMfaGate>
    <div className="min-h-screen bg-canvas pt-[env(safe-area-inset-top,0px)]">
      <header className="sticky top-0 z-30 border-b border-navigation-border bg-navigation/95 text-navigation-foreground shadow-lg shadow-black/10 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-3 sm:px-6">
          {!STANDALONE && <Link to={`/${routeBase(role)}/home`} className="inline-flex min-h-10 items-center gap-1.5 rounded-control px-2 text-[13px] text-navigation-muted hover:bg-navigation-active hover:text-navigation-foreground"><ArrowLeft className="h-4 w-4" aria-hidden />Back to app</Link>}
          <Brand inverse compact /><span className="text-[15px] font-semibold tracking-tight">TES Back Office</span><span className="rounded-full bg-warning-subtle px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-warning">Staff only</span>
        </div>
        <nav aria-label="Admin" className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto px-4 sm:px-6">
          {allowedTabs.map((t) => (
            <NavLink key={t.href} to={t.href} className={({ isActive }) => clsx("whitespace-nowrap border-b-2 px-3 py-2.5 text-[13.5px] font-medium", isActive ? "border-accent-on-dark text-navigation-foreground" : "border-transparent text-navigation-muted hover:text-navigation-foreground")}>{t.label}</NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8"><Outlet /></main>
      <ToastHost />
    </div>
    </AdminMfaGate>
  );
}
