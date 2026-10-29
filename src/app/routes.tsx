import { Suspense } from "react";
import { Routes, Route, Navigate, useLocation } from "@/lib/router-compat";
import { AppShell } from "@/app/AppShell";
import { RolePicker } from "@/app/RolePicker";
import { SignInPage } from "@/app/auth/SignInPage";
import { SignUpPage } from "@/app/auth/SignUpPage";
import { ForgotPasswordPage, ResetPasswordPage } from "@/app/auth/RecoveryPages";
import { useRole } from "@/app/RoleContext";
import { isProductionMode } from "@/lib/app-mode";
import { Skeleton } from "@/components/ui/Skeleton";

import { BuyerHomePage } from "@/features/buyer/HomePage";
import { CreateOrderPage } from "@/features/buyer/CreateOrderPage";
import { OrdersListPage, OrderDetailPage } from "@/features/orders/pages";
import { SellersListPage, SellerProfilePage } from "@/features/sellers/pages";
import { PaymentsHomePage } from "@/features/payments/pages";
import { FinancingPage } from "@/features/financing/pages";
import { AnalyticsPage } from "@/features/analytics/pages";
import { InboxPage } from "@/features/inbox/pages";
import { SettingsPage } from "@/features/settings/pages";

import { SellerHomePage } from "@/features/seller/HomePage";
import { SellerRequestsPage } from "@/features/seller/RequestsPage";
import { SellerOrdersPage } from "@/features/seller/OrdersPage";
import { SellerShipmentsPage } from "@/features/seller/ShipmentsPage";

import { AgentHomePage } from "@/features/agent/HomePage";
import { AgentDealsPage, AgentDealDetailPage } from "@/features/agent/DealsPages";
import { ProposeDealPage } from "@/features/communication/ProposeDealPage";
import { AgentDeliveriesPage } from "@/features/agent/DeliveriesPage";
import { AgentNotificationsPage } from "@/features/agent/NotificationsPage";
import { WalletPage } from "@/features/wallet/pages";
import { SourcingListPage, NewSourcingPage, SourcingDetailPage } from "@/features/sourcing/pages";
import { SourcerProfilePage } from "@/features/sourcing/ProfilePage";
import { routeBase } from "@/app/nav";
import { AdminGate, AdminDisputesPage, AdminFeesPage, AdminCommissionPage, AdminDispatchPage, AdminOverviewPage, AdminLeaderboardsPage, AdminUsersPage, AdminTransactionsPage, AdminFinancePage, AdminRequestsPage, AdminSourcersPage, AdminSourcerDispatchPage, AdminCategoriesPage, AdminAuditPage, AdminSupportPage, AdminDisputeWorkspacePage, AdminVerificationPage, AdminLogisticsPage, AdminCountriesPage, AdminStaffPage, AdminJuryPage } from "@/features/admin/lazy";
import { SupportListPage, SupportTicketPage } from "@/features/trust/SupportPages";
import { DisputesListPage, DisputeDetailPage, OpenDisputePage } from "@/features/trust/DisputePages";
import { VerificationPage } from "@/features/trust/VerificationPage";
import { JuryPage, JuryCasePage } from "@/features/trust/JuryPage";

/** Three role-scoped route trees under one shell component. §5 IA, adapted per role. */
/**
 * §10: RolePicker is a demo-mode stand-in only. In production the root route is real
 * Supabase Auth — signed out users see SignInPage, signed in users go straight to their role's
 * Home once the profile has loaded.
 */
function RootGate() {
  const { role, loading } = useRole();
  if (!isProductionMode) return <RolePicker />;
  if (loading) return <div className="flex min-h-screen items-center justify-center"><Skeleton className="h-8 w-40" /></div>;
  if (role) return <Navigate to={`/${routeBase(role)}/home`} replace />;
  return <Navigate to="/sign-in" replace />;
}

/** Links and bookmarks made before the role was renamed Transporter keep working: /agent/... -> /transporter/... */
function LegacyAgentRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={pathname.replace(/^\/agent/, "/transporter") + search + hash} replace />;
}

/** Help, disputes, verification and the community panel are available to every role. */
const trustRoutes = (
  <>
    <Route path="support" element={<SupportListPage />} />
    <Route path="support/:ticketId" element={<SupportTicketPage />} />
    <Route path="disputes" element={<DisputesListPage />} />
    <Route path="disputes/new" element={<OpenDisputePage />} />
    <Route path="disputes/:disputeId" element={<DisputeDetailPage />} />
    <Route path="verification" element={<VerificationPage />} />
    <Route path="jury" element={<JuryPage />} />
    <Route path="jury/:assignmentId" element={<JuryCasePage />} />
  </>
);

/** Back-office routes. Used by the main app (at /admin) and by the standalone admin entry (admin.html). */
export const adminRoutes = (
      <Route path="/admin" element={<AdminGate />}>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<Suspense fallback={null}><AdminOverviewPage /></Suspense>} />
        <Route path="leaderboards" element={<Suspense fallback={null}><AdminLeaderboardsPage /></Suspense>} />
        <Route path="users" element={<Suspense fallback={null}><AdminUsersPage /></Suspense>} />
        <Route path="transactions" element={<Suspense fallback={null}><AdminTransactionsPage /></Suspense>} />
        <Route path="finance" element={<Suspense fallback={null}><AdminFinancePage /></Suspense>} />
        <Route path="requests" element={<Suspense fallback={null}><AdminRequestsPage /></Suspense>} />
        <Route path="support" element={<Suspense fallback={null}><AdminSupportPage /></Suspense>} />
        <Route path="cases" element={<Suspense fallback={null}><AdminDisputeWorkspacePage /></Suspense>} />
        <Route path="verification" element={<Suspense fallback={null}><AdminVerificationPage /></Suspense>} />
        <Route path="delivery-alerts" element={<Suspense fallback={null}><AdminLogisticsPage /></Suspense>} />
        <Route path="jury" element={<Suspense fallback={null}><AdminJuryPage /></Suspense>} />
        <Route path="countries" element={<Suspense fallback={null}><AdminCountriesPage /></Suspense>} />
        <Route path="staff" element={<Suspense fallback={null}><AdminStaffPage /></Suspense>} />
        <Route path="disputes" element={<Suspense fallback={null}><AdminDisputesPage /></Suspense>} />
        <Route path="fees" element={<Suspense fallback={null}><AdminFeesPage /></Suspense>} />
        <Route path="commission" element={<Suspense fallback={null}><AdminCommissionPage /></Suspense>} />
        <Route path="dispatch" element={<Suspense fallback={null}><AdminDispatchPage /></Suspense>} />
        <Route path="sourcers" element={<Suspense fallback={null}><AdminSourcersPage /></Suspense>} />
        <Route path="sourcer-dispatch" element={<Suspense fallback={null}><AdminSourcerDispatchPage /></Suspense>} />
        <Route path="forms" element={<Suspense fallback={null}><AdminCategoriesPage /></Suspense>} />
        <Route path="audit" element={<Suspense fallback={null}><AdminAuditPage /></Suspense>} />
      </Route>
);

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RootGate />} />
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/sign-up" element={<SignUpPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      <Route path="/buyer" element={<AppShell />}>
        {trustRoutes}
        <Route index element={<Navigate to="home" replace />} />
        <Route path="sourcing" element={<SourcingListPage />} />
        <Route path="sourcing/new" element={<NewSourcingPage />} />
        <Route path="sourcing/:requestId" element={<SourcingDetailPage />} />
        <Route path="home" element={<BuyerHomePage />} />
        <Route path="orders" element={<OrdersListPage />} />
        <Route path="orders/new" element={<CreateOrderPage />} />
        <Route path="orders/:orderId" element={<OrderDetailPage />} />
        <Route path="deals/new" element={<ProposeDealPage />} />
        <Route path="sellers" element={<SellersListPage />} />
        <Route path="sellers/:sellerId" element={<SellerProfilePage />} />
        <Route path="payments" element={<PaymentsHomePage />} />
        <Route path="financing" element={<FinancingPage />} />
        <Route path="wallet" element={<WalletPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="settings/:section?" element={<SettingsPage role="buyer" />} />
      </Route>

      <Route path="/seller" element={<AppShell />}>
        {trustRoutes}
        <Route index element={<Navigate to="home" replace />} />
        <Route path="sourcing" element={<SourcingListPage />} />
        <Route path="sourcing/new" element={<NewSourcingPage />} />
        <Route path="sourcing/:requestId" element={<SourcingDetailPage />} />
        <Route path="home" element={<SellerHomePage />} />
        <Route path="requests" element={<SellerRequestsPage />} />
        <Route path="orders" element={<SellerOrdersPage />} />
        <Route path="orders/:orderId" element={<OrderDetailPage />} />
        <Route path="deals/new" element={<ProposeDealPage />} />
        <Route path="shipments" element={<SellerShipmentsPage />} />
        <Route path="payments" element={<PaymentsHomePage />} />
        <Route path="wallet" element={<WalletPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="settings/:section?" element={<SettingsPage role="seller" />} />
      </Route>

      <Route path="/transporter" element={<AppShell />}>
        {trustRoutes}
        <Route index element={<Navigate to="home" replace />} />
        <Route path="sourcing" element={<SourcingListPage />} />
        <Route path="sourcing/new" element={<NewSourcingPage />} />
        <Route path="sourcing/:requestId" element={<SourcingDetailPage />} />
        <Route path="home" element={<AgentHomePage />} />
        <Route path="deals" element={<AgentDealsPage />} />
        <Route path="deals/new" element={<ProposeDealPage />} />
        <Route path="deals/:dealId" element={<AgentDealDetailPage />} />
        <Route path="deliveries" element={<AgentDeliveriesPage />} />
        <Route path="orders/:orderId" element={<OrderDetailPage />} />
        <Route path="buyers" element={<AgentDealsPage />} />
        <Route path="sellers" element={<SellersListPage />} />
        <Route path="sellers/:sellerId" element={<SellerProfilePage />} />
        <Route path="wallet" element={<WalletPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="notifications" element={<AgentNotificationsPage />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="settings/:section?" element={<SettingsPage role="agent" />} />
      </Route>

      <Route path="/agent/*" element={<LegacyAgentRedirect />} />

      <Route path="/sourcer" element={<AppShell />}>
        {trustRoutes}
        <Route index element={<Navigate to="sourcing" replace />} />
        <Route path="home" element={<Navigate to="/sourcer/sourcing" replace />} />
        <Route path="sourcing" element={<SourcingListPage />} />
        <Route path="sourcing/:requestId" element={<SourcingDetailPage />} />
        <Route path="profile" element={<SourcerProfilePage />} />
        <Route path="wallet" element={<WalletPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="inbox" element={<InboxPage />} />
      </Route>

      {adminRoutes}

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
