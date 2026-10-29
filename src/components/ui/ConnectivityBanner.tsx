import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

/** Shown only while the device is offline. Actions that move money or change records need a connection, and the app says so instead of failing silently. */
export function ConnectivityBanner() {
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  if (online) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-ink px-4 py-2 text-[13px] font-medium text-primary-foreground pt-[max(0.5rem,env(safe-area-inset-top))]">
      <WifiOff className="h-4 w-4" aria-hidden />You're offline. Payments and changes will work again when you reconnect.
    </div>
  );
}
