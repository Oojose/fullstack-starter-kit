import { useCallback, useEffect, useRef } from "react";

/** How far before the end of the list the next batch is requested (px): early enough that the reader never sees the end. */
export const LOOKAHEAD_PX = 600;

/**
 * Calls `onNear` when the element it is attached to comes within LOOKAHEAD_PX of the screen, so the next batch is on its way before the reader reaches the end.
 * Put `ref` on an empty element under the list. `enabled` is false while there is nothing more to load or a load is already running.
 */
export function useEndOfList(onNear: () => void, enabled: boolean) {
  const observer = useRef<IntersectionObserver | null>(null);
  const latest = useRef(onNear); latest.current = onNear;
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect(); observer.current = null;
    if (!el || !enabled || typeof IntersectionObserver === "undefined") return;
    observer.current = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) latest.current(); }, { rootMargin: `0px 0px ${LOOKAHEAD_PX}px 0px` });
    observer.current.observe(el);
  }, [enabled]);
  useEffect(() => () => observer.current?.disconnect(), []);
  return ref;
}
