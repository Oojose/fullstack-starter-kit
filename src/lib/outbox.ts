import { MAX_ATTEMPTS, dueItems, isExpired, retried, shouldQueue, type OutboxItem, type OutboxKind } from "./outboxRules";

/** The saved queue, kept on this device per account. Storage may be unavailable (private window): then nothing is queued and sends simply fail as they used to. */
export type OutboxStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const KEY = (userId: string) => `tes:outbox:${userId}`;
const listeners = new Set<() => void>();
export const subscribeOutbox = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const notify = () => listeners.forEach((fn) => fn());

export function readOutbox(store: OutboxStore, userId: string): OutboxItem[] {
  try { const v = JSON.parse(store.getItem(KEY(userId)) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeOutbox(store: OutboxStore, userId: string, items: OutboxItem[]): boolean {
  try { if (items.length === 0) store.removeItem(KEY(userId)); else store.setItem(KEY(userId), JSON.stringify(items)); notify(); return true; } catch { return false; }
}

export const pendingFor = (store: OutboxStore, userId: string, kind: OutboxKind, target: string) => readOutbox(store, userId).filter((i) => i.kind === kind && i.target === target);
export function discard(store: OutboxStore, userId: string, id: string): void { writeOutbox(store, userId, readOutbox(store, userId).filter((i) => i.id !== id)); }
export function clearOutbox(store: OutboxStore, userId: string): void { try { store.removeItem(KEY(userId)); notify(); } catch { /* nothing to clear */ } }

export type Sender = (target: string, body: string, idempotencyKey: string) => Promise<void>;
export type Senders = Record<OutboxKind, Sender>;

/**
 * Send now; if there is no signal (or the network fails part-way), keep it and send later. Returns "queued" so the screen can show "Waiting to send".
 * A real refusal from the server is thrown, never queued.
 */
export async function sendOrQueue(store: OutboxStore, online: boolean, input: { userId: string; kind: OutboxKind; target: string; body: string }, send: Sender, now = Date.now()): Promise<"sent" | "queued"> {
  const id = crypto.randomUUID();
  const queue = (): "queued" => {
    const item: OutboxItem = { id, ...input, createdAt: now, attempts: 0, nextAt: now };
    if (!writeOutbox(store, input.userId, [...readOutbox(store, input.userId), item])) throw new Error("You're offline and this device can't hold the message. Try again when you have a connection.");
    return "queued";
  };
  if (!online) return queue();
  try { await send(input.target, input.body, id); return "sent"; }
  catch (e) { if (shouldQueue(e, online)) return queue(); throw e; }
}

export interface FlushResult { sent: OutboxItem[]; dropped: { item: OutboxItem; reason: string }[] }
/** Try everything that is due. Called when the connection returns, when the tab comes back, and every few seconds. */
export async function flushOutbox(store: OutboxStore, userId: string, senders: Senders, online: boolean, now = Date.now()): Promise<FlushResult> {
  const result: FlushResult = { sent: [], dropped: [] };
  if (!online) return result;
  let items = readOutbox(store, userId);
  for (const it of items.filter((i) => isExpired(i, now))) result.dropped.push({ item: it, reason: "It could not be sent within a day." });
  items = items.filter((i) => !isExpired(i, now));
  for (const it of dueItems(items, now)) {
    try { await senders[it.kind](it.target, it.body, it.id); result.sent.push(it); items = items.filter((i) => i.id !== it.id); }
    catch (e) {
      if (shouldQueue(e, true) && it.attempts + 1 < MAX_ATTEMPTS) items = items.map((i) => (i.id === it.id ? retried(i, now) : i));
      else { result.dropped.push({ item: it, reason: shouldQueue(e, true) ? "It could not be sent after several tries." : (e as Error).message }); items = items.filter((i) => i.id !== it.id); }
    }
  }
  writeOutbox(store, userId, items);
  return result;
}
