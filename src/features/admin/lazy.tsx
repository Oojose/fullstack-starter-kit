import { lazy, Suspense, type ComponentType } from "react";
import { Navigate } from "@/lib/router-compat";
import { useQuery } from "@tanstack/react-query";
import { adminRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";

/**
 * The back office is NOT part of the public application bundle. Every admin screen is a separate chunk that is only downloaded after
 * the server has confirmed (profiles.is_platform_admin, via adminRepository.isAdmin) that this signed-in account is an administrator.
 * Anyone else — signed out, or signed in as a buyer/seller/transporter/sourcer — gets the same "page not found" as a URL that doesn't exist,
 * and never receives back-office code. This is a UX/privacy layer; the real protection is that every admin read/write is re-checked in the database.
 */
const page = <T extends object, K extends keyof T>(load: () => Promise<T>, name: K) =>
  lazy(async () => {
    const module = await load();
    const component = module[name];
    if (typeof component !== "function") throw new Error("The requested admin page is not a component.");
    return { default: component as ComponentType };
  });

export const LazyAdminLayout = page(() => import("./AdminLayout"), "AdminLayout");
export const AdminOverviewPage = page(() => import("./backoffice"), "AdminOverviewPage");
export const AdminLeaderboardsPage = page(() => import("./backoffice"), "AdminLeaderboardsPage");
export const AdminUsersPage = page(() => import("./backoffice"), "AdminUsersPage");
export const AdminTransactionsPage = page(() => import("./backoffice"), "AdminTransactionsPage");
export const AdminFinancePage = page(() => import("./backoffice"), "AdminFinancePage");
export const AdminRequestsPage = page(() => import("./backoffice"), "AdminRequestsPage");
export const AdminDisputesPage = page(() => import("./pages"), "AdminDisputesPage");
export const AdminFeesPage = page(() => import("./pages"), "AdminFeesPage");
export const AdminCommissionPage = page(() => import("./pages"), "AdminCommissionPage");
export const AdminDispatchPage = page(() => import("./pages"), "AdminDispatchPage");
export const AdminSourcersPage = page(() => import("./governance"), "AdminSourcersPage");
export const AdminSourcerDispatchPage = page(() => import("./governance"), "AdminSourcerDispatchPage");
export const AdminCategoriesPage = page(() => import("./governance"), "AdminCategoriesPage");
export const AdminAuditPage = page(() => import("./governance"), "AdminAuditPage");
export const AdminSupportPage = page(() => import("./workspace"), "AdminSupportPage");
export const AdminDisputeWorkspacePage = page(() => import("./workspace"), "AdminDisputeWorkspacePage");
export const AdminVerificationPage = page(() => import("./workspace"), "AdminVerificationPage");
export const AdminLogisticsPage = page(() => import("./workspace"), "AdminLogisticsPage");
export const AdminCountriesPage = page(() => import("./workspace"), "AdminCountriesPage");
export const AdminStaffPage = page(() => import("./workspace"), "AdminStaffPage");
export const AdminJuryPage = page(() => import("./workspace"), "AdminJuryPage");

function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="max-w-md text-center">
        <p className="text-[64px] font-semibold leading-none text-ink">404</p>
        <h1 className="mt-4">Page not found</h1>
        <p className="mt-2 text-[14px] text-body">The page you're looking for doesn't exist or has moved.</p>
        <a href="/" className="mt-6 inline-flex min-h-11 items-center rounded-control bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover">Go home</a>
      </div>
    </div>
  );
}

const Loading = () => <div className="p-8"><Skeleton className="h-10 w-64" /></div>;

/** Route element for /admin. Public bundle, tiny. Renders the lazy back office only for a confirmed administrator. */
export function AdminGate() {
  const { role, loading } = useRole();
  const { data: isAdmin, isLoading, isError, refetch } = useQuery({ queryKey: ["is-admin"], queryFn: () => adminRepository.isAdmin(), enabled: Boolean(role), retry: 1 });
  if (loading || (role && isLoading)) return <Loading />;
  if (!role) return <Navigate to="/sign-in" replace />;
  if (isError) return <div className="p-8"><ErrorState message="Couldn't verify your access. Check your connection and try again." onRetry={() => refetch()} /></div>;
  if (!isAdmin) return <NotFound />;
  return <Suspense fallback={<Loading />}><LazyAdminLayout /></Suspense>;
}
