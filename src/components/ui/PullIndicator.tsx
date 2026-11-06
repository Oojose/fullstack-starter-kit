import { RefreshCw } from "lucide-react";
import { PULL_THRESHOLD, resist } from "@/lib/pullMath";

/** The little circle that follows a pull-down on a phone. Announced politely to screen readers while refreshing. */
export function PullIndicator({ pull, refreshing }: { pull: number; refreshing: boolean }) {
  if (pull <= 0 && !refreshing) return null;
  const ready = pull >= resist(PULL_THRESHOLD);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-12 z-20 flex justify-center lg:hidden" style={{ transform: `translateY(${Math.max(0, pull - 28)}px)` }} role="status" aria-live="polite">
      <span className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface shadow-md">
        <RefreshCw className={`h-4 w-4 ${ready || refreshing ? "text-primary" : "text-body"} ${refreshing ? "animate-spin" : ""}`} style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }} aria-hidden />
        <span className="sr-only">{refreshing ? "Refreshing" : ready ? "Release to refresh" : "Pull to refresh"}</span>
      </span>
    </div>
  );
}
