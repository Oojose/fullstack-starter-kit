import { clsx } from "clsx";

/** Shared surface primitive. Keep hierarchy quiet; reserve colour for actions and meaningful states. */
export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={clsx("min-w-0 rounded-2xl border border-border/75 bg-surface p-4 shadow-subtle sm:p-[18px]", className)}>{children}</div>;
}
