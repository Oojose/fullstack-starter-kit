/**
 * Saved drafts: what someone has typed into a form is kept on this device so leaving the screen, a dropped connection or an expired sign-in does not lose it.
 * Pure functions over a Storage-like object (tested without a browser). Drafts are per account, expire after a week, and are wiped when the person signs out on purpose.
 */
export type DraftStore = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
export const DRAFT_PREFIX = "tes:draft:";
export const DRAFT_TTL_MS = 7 * 24 * 3_600_000;

export const draftKey = (userId: string, name: string) => `${DRAFT_PREFIX}${userId}:${name}`;

export function readDraft<T>(store: DraftStore, key: string, fallback: T, now = Date.now()): T {
  try {
    const raw = store.getItem(key);
    if (!raw) return fallback;
    const { v, at } = JSON.parse(raw) as { v: T; at: number };
    if (typeof at !== "number" || now - at > DRAFT_TTL_MS) { store.removeItem(key); return fallback; }
    return v;
  } catch { return fallback; }
}

/** Saves the value, or removes the draft when it is back to its starting value (nothing to remember). */
export function writeDraft<T>(store: DraftStore, key: string, value: T, initial: T, now = Date.now()): void {
  try {
    if (JSON.stringify(value) === JSON.stringify(initial)) store.removeItem(key);
    else store.setItem(key, JSON.stringify({ v: value, at: now }));
  } catch { /* storage full or blocked: drafts are a convenience, never a requirement */ }
}

export function clearDraftsWithPrefix(store: DraftStore, prefix: string): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k?.startsWith(prefix)) doomed.push(k); }
    doomed.forEach((k) => store.removeItem(k));
  } catch { /* nothing to clear */ }
}
