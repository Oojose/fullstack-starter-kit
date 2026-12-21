import * as Sentry from "@sentry/react";

let initialized = false;

export function initSentry(): void {
  if (initialized) return;
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;
  initialized = true;

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    maxBreadcrumbs: 30,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    tracesSampleRate: import.meta.env.PROD ? 0.05 : 0,
    integrations: import.meta.env.PROD ? [Sentry.browserTracingIntegration()] : [],
    beforeSend(event) {
      // Avoid transmitting identity, financial or delivery data to telemetry.
      event.user = undefined;
      if (event.request) {
        delete event.request.headers;
        delete event.request.cookies;
        delete event.request.data;
        if (event.request.url) {
          try {
            const url = new URL(event.request.url);
            url.search = "";
            url.hash = "";
            event.request.url = url.toString();
          } catch {
            event.request.url = event.request.url.split(/[?#]/, 1)[0];
          }
        }
      }
      return event;
    },
    beforeBreadcrumb(breadcrumb) {
      if (breadcrumb.category === "navigation" && typeof breadcrumb.data?.to === "string") {
        try {
          const url = new URL(breadcrumb.data.to, window.location.origin);
          breadcrumb.data.to = `${url.origin}${url.pathname}`;
        } catch {
          breadcrumb.data.to = "[redacted route]";
        }
      }
      return breadcrumb;
    },
  });
}
