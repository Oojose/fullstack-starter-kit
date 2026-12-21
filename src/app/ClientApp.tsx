import { initSentry } from "@/instrument.client";
import { AppErrorBoundary } from "@/app/ErrorBoundary";
import { AppRoutes } from "@/app/routes";
import { RoleProvider } from "@/app/RoleContext";
import { ConnectivityBanner } from "@/components/ui/ConnectivityBanner";

/** The whole original app, rendered in the browser. */
export default function ClientApp() {
  initSentry();
  return (
    <AppErrorBoundary>
      <ConnectivityBanner />
      <RoleProvider>
        <AppRoutes />
      </RoleProvider>
    </AppErrorBoundary>
  );
}
