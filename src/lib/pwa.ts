/** Installable-app support. The service worker only caches public build assets and an offline page (see public/sw.js); nothing personal is ever stored. */
export function registerServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => { /* the app works without it */ }); });
}
/** Called on sign-out so a shared device keeps nothing from the session. */
export async function clearOfflineCaches(): Promise<void> {
  try {
    navigator.serviceWorker?.controller?.postMessage("clear-caches");
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  } catch { /* nothing to clear */ }
}
