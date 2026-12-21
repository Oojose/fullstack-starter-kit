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
  const { role, userId } = useRole();
  const { pathname } = useLocation();
  const { data: access, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-access", userId], queryFn: () => adminRepository.access(), enabled: Boolean(role && userId) });
  if (!role || !userId) return <Navigate to="/sign-in" replace />;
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
        <header className="sticky top-0 z-30 border-b border-border/75 bg-surface/95 text-ink backdrop-blur-2xl">
          <div className="mx-auto flex min-h-[68px] max-w-[1600px] items-center gap-3 px-4 sm:px-6">
            {!STANDALONE && <Link to={`/${routeBase(role)}/home`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[13px] text-body transition-colors hover:bg-canvas hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Back to app</Link>}
            <Brand compact />
            <div className="min-w-0"><p className="text-[14px] font-semibold tracking-tight text-ink">TES Back Office</p><p className="text-[11px] text-body">Operations workspace</p></div>
            <span className="ml-auto rounded-full border border-warning/25 bg-warning-subtle px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-warning">Restricted access</span>
          </div>
        </header>
        <div className="mx-auto grid w-full max-w-[1600px] gap-5 px-3 py-4 sm:px-5 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-8 lg:px-7 lg:py-7">
          <aside className="min-w-0 lg:sticky lg:top-[88px] lg:max-h-[calc(100vh-112px)] lg:self-start lg:overflow-y-auto">
            <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-body">Operations</p>
            <nav aria-label="Admin" className="flex gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-surface p-1.5 shadow-subtle lg:flex-col lg:overflow-visible">
              {allowedTabs.map((t) => (
                <NavLink key={t.href} to={t.href} className={({ isActive }) => clsx("flex min-h-10 shrink-0 items-center rounded-xl px-3 py-2 text-[12.5px] font-medium transition-colors duration-local lg:w-full", isActive ? "bg-primary-subtle text-primary" : "text-body hover:bg-canvas hover:text-ink")}>{t.label}</NavLink>
              ))}
            </nav>
          </aside>
          <main className="min-w-0 rounded-2xl border border-border/70 bg-surface p-4 shadow-subtle sm:p-6 lg:p-7"><Outlet /></main>
        </div>
        <ToastHost />
      </div>
    </AdminMfaGate>
  );
}
