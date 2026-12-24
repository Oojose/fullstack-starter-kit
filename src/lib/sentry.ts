import * as Sentry from "@sentry/react";

let initialized = false;

/** Browser-only monitoring. Collection is opt-in via VITE_SENTRY_DSN. */
export function initSentry(): void {
  if (typeof window === "undefined" || initialized) return;
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;

  initialized = true;
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    sendDefaultPii: false,
    tracesSampleRate: import.meta.env.PROD ? 0.05 : 0,
    beforeSend(event) {
      delete event.user;
      delete event.breadcrumbs;
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
        if (event.request.url) {
          try {
            const url = new URL(event.request.url);
            event.request.url = url.origin + url.pathname;
          } catch {
            event.request.url = undefined;
          }
        }
      }
      return event;
    },
  });
}
