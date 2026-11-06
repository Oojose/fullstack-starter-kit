import { useRef } from "react";

/**
 * One key for ONE user action, e.g. one click of "Place order". Every retry of that action (a double-click, a dropped connection) sends the same key, so the server
 * carries the action out once. Call `renew()` after the action succeeded, so the next action on the same screen gets a fresh key.
 */
export function useIdempotencyKey(): { current: () => string; renew: () => void } {
  const ref = useRef<string>("");
  const make = () => { ref.current = crypto.randomUUID(); };
  return { current: () => { if (!ref.current) make(); return ref.current; }, renew: make };
}
