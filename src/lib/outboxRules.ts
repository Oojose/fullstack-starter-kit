/**
 * The retry queue for chat messages. A message written with no signal (or when the connection drops mid-send) waits on this device and is sent when the network returns.
 * Only messages go here. Payments, withdrawals and orders are never queued behind the person's back: a stale "pay" or "withdraw" must not fire hours later.
 * Pure rules, tested without a browser. Each item carries its own idempotency key, so a retry after an unclear failure cannot post the message twice.
 */
export type OutboxKind = "order-message" | "sourcing-message";
export interface OutboxItem {
  id: string;            // also the Idempotency-Key
  userId: string;
  kind: OutboxKind;
  target: string;        // conversation id or sourcing request id
  body: string;
  createdAt: number;
  attempts: number;
  nextAt: number;
}

export const OUTBOX_TTL_MS = 24 * 3_600_000;   // a message not sent within a day is dropped, and the person is told
export const MAX_ATTEMPTS = 8;
const BASE_MS = 5_000, CAP_MS = 5 * 60_000;

/** 5s, 10s, 20s … up to 5 minutes. */
export const backoffMs = (attempts: number) => Math.min(BASE_MS * 2 ** Math.max(0, attempts), CAP_MS);

/** Queue it when we are offline, or when the failure was the network itself. A refusal from the server ("you're not part of this conversation") must not be retried. */
export function shouldQueue(error: unknown, online: boolean): boolean {
  if (!online) return true;
  return !!error && typeof error === "object" && (error as { kind?: string }).kind === "network";
}

export const isExpired = (item: OutboxItem, now: number) => now - item.createdAt > OUTBOX_TTL_MS;

/** Items ready to try now, oldest first. For one conversation only the oldest is tried, so messages always arrive in the order they were written. */
export function dueItems(items: OutboxItem[], now: number): OutboxItem[] {
  const seen = new Set<string>(); const due: OutboxItem[] = [];
  for (const it of [...items].sort((a, b) => a.createdAt - b.createdAt)) {
    const lane = `${it.kind}:${it.target}`;
    if (seen.has(lane)) continue;
    seen.add(lane);
    if (it.nextAt <= now) due.push(it);
  }
  return due;
}

export function retried(item: OutboxItem, now: number): OutboxItem { return { ...item, attempts: item.attempts + 1, nextAt: now + backoffMs(item.attempts) }; }
