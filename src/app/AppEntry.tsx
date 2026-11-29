import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { LoaderCircle } from "lucide-react";
import { Brand } from "@/components/ui/Brand";

const ClientApp = lazy(() => import("@/app/ClientApp"));

function AppLoadingScreen() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-canvas px-6 text-center"
    >
      <div className="flex flex-col items-center gap-5">
        <Brand tagline />
        <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-primary motion-reduce:animate-none" />
        <p className="text-sm text-body">Opening your workspace…</p>
      </div>
    </main>
  );
}

export function AppEntry() {
  return (
    <ClientOnly fallback={<AppLoadingScreen />}>
      <Suspense fallback={<AppLoadingScreen />}>
        <ClientApp />
      </Suspense>
    </ClientOnly>
  );
}
