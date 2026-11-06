/** Installable-app support. The service worker only caches public build assets and an offline page (see public/sw.js); nothing personal is ever stored. */
export function registerServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  const register = () => { navigator.serviceWorker.register("/sw.js").catch(() => { /* the app works without it */ }); };
  if (document.readyState === "complete") register(); else window.addEventListener("load", register, { once: true });   // called after load too (from an effect)
}
/** Called on sign-out so a shared device keeps nothing from the session. */
export async function clearOfflineCaches(): Promise<void> {
  try {
    navigator.serviceWorker?.controller?.postMessage("clear-caches");
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  } catch { /* nothing to clear */ }
}
