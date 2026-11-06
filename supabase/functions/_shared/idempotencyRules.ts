/** Idempotency: the rules, pure (no I/O). The wrapper that applies them is idempotency.ts. */

/** The client's key for ONE user action (one click of "Place order"). 16 to 80 URL-safe characters (a UUID fits). Anything else is ignored, not trusted. */
export function parseIdempotencyKey(header: string | null): string | null {
  const k = header?.trim() ?? "";
  return /^[A-Za-z0-9_-]{16,80}$/.test(k) ? k : null;
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A request that started but never finished (the function crashed) can be taken over after this long. */
export const STALE_AFTER_MS = 2 * 60_000;
/** Saved answers are kept this long, then pruned. A retry after this is a new request. */
export const KEEP_FOR_MS = 48 * 3_600_000;

export interface SavedRequest { requestHash: string; state: "in_progress" | "done"; status: number | null; updatedAt: string }
export type Decision = "replay" | "mismatch" | "busy" | "takeover";

/**
 * What to do when the key has been seen before:
 *  - same key, different request body      -> mismatch (a bug or misuse: refuse, never guess)
 *  - already finished                      -> replay the saved answer, do the work again NEVER
 *  - still running, and recent             -> busy (the first attempt is in flight: don't start a second)
 *  - still "running" but long dead         -> takeover (the first attempt crashed)
 */
export function decide(saved: SavedRequest, requestHash: string, now: number): Decision {
  if (saved.requestHash !== requestHash) return "mismatch";
  if (saved.state === "done") return "replay";
  return now - new Date(saved.updatedAt).getTime() < STALE_AFTER_MS ? "busy" : "takeover";
}
