import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "@/lib/repositories/errors";
import { urlBase64ToBytes } from "@/lib/base64url";

/**
 * Alerts on this device (web push). The browser asks the person for permission, hands back a private address for this device, and we store it so the server can send alerts there.
 * Nothing is sent unless the person turns it on, and turning it off removes the device from our records.
 */
export type PushState = "unsupported" | "unconfigured" | "blocked" | "off" | "on";

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ?? "";

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
async function registration() { return (await navigator.serviceWorker.getRegistration()) ?? null; }   // null in development: the service worker is registered in production builds only

export async function pushState(): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (!VAPID_PUBLIC_KEY) return "unconfigured";
  if (Notification.permission === "denied") return "blocked";
  const reg = await registration();
  if (!reg) return "unsupported";
  return (await reg.pushManager.getSubscription()) && Notification.permission === "granted" ? "on" : "off";
}

export async function enablePush(): Promise<void> {
  if (!supabase) throw notConfiguredError("Supabase");
  if ((await pushState()) === "unsupported") throw new RepositoryError("This browser can't receive alerts. On an iPhone, add TES to your Home Screen first.", "validation");
  if (!VAPID_PUBLIC_KEY) throw notConfiguredError("Push alerts");
  if ((await Notification.requestPermission()) !== "granted") throw new RepositoryError("Notifications are blocked for this site. Allow them in your browser settings, then try again.", "authorization");
  const reg = await registration();
  if (!reg) throw new RepositoryError("The app isn't ready for alerts yet. Reload the page and try again.", "validation");
  const vapidBytes = urlBase64ToBytes(VAPID_PUBLIC_KEY);
  const applicationServerKey = new ArrayBuffer(vapidBytes.byteLength);
  new Uint8Array(applicationServerKey).set(vapidBytes);
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey }));
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new RepositoryError("This browser gave an incomplete alert address. Try again.", "network");
  const { error } = await supabase.rpc("save_push_subscription", { p_endpoint: json.endpoint, p_p256dh: json.keys.p256dh, p_auth: json.keys.auth, p_user_agent: navigator.userAgent });
  if (error) throw new RepositoryError("We couldn't save this device for alerts. Try again.", "network");
}

export async function disablePush(): Promise<void> {
  const sub = await (await registration())?.pushManager.getSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await supabase?.rpc("remove_push_subscription", { p_endpoint: endpoint });
}
