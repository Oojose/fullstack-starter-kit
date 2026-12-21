import React from "react";
import * as Sentry from "@sentry/react";
import { reportLovableError } from "@/lib/lovable-error-reporting";

interface State {
  error: Error | null;
  correlationId: string | null;
}

/**
 * Top-level boundary. Preserve the original exception and report it to Lovable's
 * production telemetry so startup and route failures can be diagnosed from Sentry.
 */
export class AppErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  override state: State = { error: null, correlationId: null };
  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }
  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    const correlationId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `err-${Date.now().toString(36)}`;
    this.setState({ correlationId });
    // eslint-disable-next-line no-console
    console.error(`[${correlationId}]`, error, info.componentStack);
    Sentry.captureException(error, {
      tags: { correlation_id: correlationId, boundary: "app" },
      extra: { componentStack: info.componentStack ?? "unavailable" },
    });
    try {
      reportLovableError(error, {
        correlationId,
        componentStack: info.componentStack ?? "unavailable",
      });
    } catch (reportError) {
      // Telemetry must never cause or compound the original rendering failure.
      // eslint-disable-next-line no-console
      console.error(`[${correlationId}] error reporting failed`, reportError);
    }
  }
  override render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center p-6">
          <div className="max-w-sm rounded-card border border-border bg-surface p-6 text-center shadow-subtle">
            <h2 className="mb-1">Something went wrong</h2>
            <p className="mb-4 text-body text-sm">
              This page hit an unexpected error. Your data is safe — nothing was submitted twice.
            </p>
            {this.state.correlationId && (
              <p className="mb-4 text-xs text-body" role="status">
                Reference: <code>{this.state.correlationId}</code>
              </p>
            )}
            <button
              className="rounded-control bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
              onClick={() => location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
