import React from "react";
import { Button } from "@/components/ui/Button";

interface State { error: Error | null }

/**
 * Top-level error boundary. Per blueprint §31, every failure needs a correlation ID
 * so it can be traced through Edge Functions and audit records.
 */
export class AppErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  override state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    const correlationId = crypto.randomUUID();
    // eslint-disable-next-line no-console
    console.error(`[${correlationId}]`, error, info.componentStack);
  }
  override render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center p-6">
          <div className="max-w-sm rounded-card border border-border bg-surface p-6 text-center shadow-subtle">
            <h2 className="mb-1">Something went wrong</h2>
            <p className="mb-4 text-body text-sm">
              This page could not load. Reload and check the status of your last action before trying again.
            </p>
            <Button
              onClick={() => location.reload()}
            >
              Reload
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
