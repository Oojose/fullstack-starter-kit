import { useEffect, useState } from "react";
import { PULL_THRESHOLD, canStartPull, resist } from "@/lib/pullMath";

const inScroller = (el: Element | null): boolean => {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight) return true;
  }
  return false;
};

/**
 * Swipe down at the top of a screen to refresh it (phones). `onRefresh` should resolve when the new data has arrived. The browser's own pull-to-refresh is switched off in
 * styles.css (overscroll-behavior) so the two do not fight.
 */
export function usePullToRefresh(onRefresh: () => Promise<unknown>): { pull: number; refreshing: boolean } {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    let startY: number | null = null, current = 0, busy = false;
    const onStart = (e: TouchEvent) => {
      const t = e.target as Element | null;
      startY = busy || e.touches.length !== 1 || !canStartPull({ scrollY: window.scrollY, modalOpen: Boolean(document.querySelector("dialog[open]")), targetTag: t?.tagName ?? "", insideScroller: inScroller(t) }) ? null : e.touches[0]!.clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      if (window.scrollY > 0) { startY = null; current = 0; setPull(0); return; }
      current = resist(e.touches[0]!.clientY - startY);
      setPull(current);
    };
    const onEnd = async () => {
      if (startY === null) return;
      startY = null;
      if (current < resist(PULL_THRESHOLD)) { current = 0; setPull(0); return; }
      busy = true; setRefreshing(true); setPull(resist(PULL_THRESHOLD));
      try { await Promise.all([onRefresh(), new Promise((r) => setTimeout(r, 600))]); }   // at least a moment on screen, so it never looks like nothing happened
      finally { busy = false; current = 0; setRefreshing(false); setPull(0); }
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => { document.removeEventListener("touchstart", onStart); document.removeEventListener("touchmove", onMove); document.removeEventListener("touchend", onEnd); document.removeEventListener("touchcancel", onEnd); };
  }, [onRefresh]);
  return { pull, refreshing };
}
