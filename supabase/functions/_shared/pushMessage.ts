/** Web push: the message and the rules for what to do with a refusal. Pure, no I/O (the network part is webPush.ts). */

export interface VapidConfig { publicKey: string; privateKey: string; subject: string }
type Env = { get(k: string): string | undefined };
const denoEnv: Env = { get: (k) => (globalThis as { Deno?: { env: Env } }).Deno?.env.get(k) };

/** Push needs a VAPID key pair (generate once with `npx web-push generate-vapid-keys`). `VAPID_SUBJECT` is a mailto: or https: contact the push services can reach. Off unless all three are set. */
export function vapidConfig(env: Env = denoEnv): VapidConfig | null {
  const publicKey = env.get("VAPID_PUBLIC_KEY")?.trim(), privateKey = env.get("VAPID_PRIVATE_KEY")?.trim(), subject = env.get("VAPID_SUBJECT")?.trim();
  return publicKey && privateKey && subject && /^(mailto:|https:\/\/)/.test(subject) ? { publicKey, privateKey, subject } : null;
}

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** What the service worker receives. Kept well under the 4 KB limit; `tag` makes a repeat of the same notification replace itself instead of stacking. */
export function pushPayload(i: { notificationId: string; title: string; body: string; url: string | null }): string {
  return JSON.stringify({ tag: i.notificationId, title: clip(oneLine(i.title), 80), body: clip(oneLine(i.body), 180), url: i.url && i.url.startsWith("/") ? i.url : "/" });
}

export type PushFailure = { gone: boolean; permanent: boolean };
/** 404 / 410: the person turned notifications off or uninstalled the app: forget the device. 400 / 401 / 403 / 413: our request is wrong (bad VAPID key, too big): retrying will not help. 429 and 5xx: try later. */
export function classifyPushStatus(status: number): PushFailure {
  if (status === 404 || status === 410) return { gone: true, permanent: true };
  if (status === 429 || status >= 500 || status === 0) return { gone: false, permanent: false };
  return { gone: false, permanent: true };
}
