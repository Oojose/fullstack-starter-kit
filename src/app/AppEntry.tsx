import { ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const ClientApp = lazy(() => import("@/app/ClientApp"));

export function AppEntry() {
  return (
    <ClientOnly fallback={<div className="min-h-screen bg-canvas" />}>
      <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
        <ClientApp />
      </Suspense>
    </ClientOnly>
  );
}
