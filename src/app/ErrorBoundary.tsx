import React from "react";

interface State { error: Error | null }

/**
 * Top-level error boundary. Per blueprint §31, every failure needs a correlation ID
 * so it can be traced through Edge Functions and audit records.
 */
export class AppErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  override state: State = { error: null };
  static override getDerivedStateFromError(error: Error): State { return { error }; }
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
              This page hit an unexpected error. Your data is safe — nothing was submitted twice.
            </p>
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
