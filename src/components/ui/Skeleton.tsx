import { clsx } from "clsx";

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-control bg-border/60", className)} aria-hidden />;
}

/** Placeholder for a loading list: three stacked rows. `height` is a Tailwind height class. */
export function SkeletonRows({ height = "h-16", className }: { height?: string; className?: string }) {
  return <div className={clsx("space-y-2", className)}>{[0, 1, 2].map((i) => <Skeleton key={i} className={height} />)}</div>;
}

/** Placeholder for a loading row of summary cards. */
export function SkeletonCards() {
  return <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
}
