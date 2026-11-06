/** The arithmetic and rules behind pull-to-refresh. Pure, so they can be tested without a browser. The gesture itself is in pullToRefresh.ts. */
/** How far (px) the person must pull before letting go refreshes. */
export const PULL_THRESHOLD = 70;
export const MAX_PULL = 110;

/** The indicator follows the finger with growing resistance, so it never runs away: 0 → 0, small pulls ≈ 1:1, long pulls flatten out near MAX_PULL. Pure. */
export function resist(dy: number): number {
  if (dy <= 0) return 0;
  return Math.min(MAX_PULL, MAX_PULL * (1 - Math.exp(-dy / MAX_PULL)));
}

/** A pull only counts when the page is at the very top, nothing modal is open, and the touch did not start in a field or a scrolling panel. Pure given its inputs. */
export function canStartPull(i: { scrollY: number; modalOpen: boolean; targetTag: string; insideScroller: boolean }): boolean {
  return i.scrollY <= 0 && !i.modalOpen && !i.insideScroller && !/^(INPUT|TEXTAREA|SELECT)$/.test(i.targetTag);
}
