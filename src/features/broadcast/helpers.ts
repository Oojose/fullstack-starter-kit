/** Pure helpers for broadcast requests (tested in src/test/broadcast.test.ts). */
export const EXPIRY_OPTIONS = [
  { minutes: 15, label: "15 minutes" }, { minutes: 30, label: "30 minutes" }, { minutes: 60, label: "1 hour" }, { minutes: 240, label: "4 hours" }, { minutes: 1440, label: "24 hours" },
] as const;
export const RADIUS_OPTIONS = [10, 25, 50, 100] as const;

export function secondsLeft(expiresAt: string, now = Date.now()): number {
  const t = new Date(expiresAt).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((t - now) / 1000));
}

/** "Closed", "42 s", "12 min", "2 h 05 min". */
export function countdownLabel(sec: number): string {
  if (sec <= 0) return "Closed";
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, "0")} min`;
}

/** The database raises "TAKEN: …" when two people accept at once and someone else won. */
export const isTaken = (message: string) => /\bTAKEN\b/.test(message);
export const friendlyClaimError = (message: string) => (isTaken(message) ? "Someone else responded first, or the request has closed. Keep an eye out for the next one." : message);

export function priceProblem(price: number, max: number): string | null {
  if (!Number.isFinite(price) || price <= 0) return "Enter your price per unit.";
  if (price > max) return `The buyer's limit is ${max}. Enter that or less.`;
  return null;
}

export interface ComposerInput { item: string; category: string; quantity: number; maxUnitPrice: number; city: string }
export function composerProblems(f: ComposerInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.item.trim().length < 2) e.item = "Say what you need, in your own words.";
  if (!f.category) e.category = "Choose a category, or “Something else”.";
  if (!(f.quantity > 0)) e.quantity = "Enter how many you need.";
  if (!(f.maxUnitPrice > 0)) e.maxUnitPrice = "Enter the most you will pay per unit. Sellers accept at this price or lower.";
  if (f.city.trim().length < 2) e.city = "Say which city it should be delivered to.";
  return e;
}

/** What to tell the buyer once the request is sent. */
export function sentMessage(recipients: number): { ok: boolean; text: string } {
  if (recipients <= 0) return { ok: false, text: "No sellers are registered for this in that area yet. Try a wider area, choose a seller yourself, or post it for Sourcers." };
  return { ok: true, text: `Sent to ${recipients} ${recipients === 1 ? "person" : "people"} nearby. The first to accept gets the order — you'll be notified.` };
}
