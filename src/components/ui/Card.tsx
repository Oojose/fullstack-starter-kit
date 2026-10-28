import { clsx } from "clsx";

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={clsx("min-w-0 rounded-card border border-border bg-surface p-4", className)}>{children}</div>;
}
