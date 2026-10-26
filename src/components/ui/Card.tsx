import { clsx } from "clsx";

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={clsx("rounded-card border border-border bg-surface p-4 shadow-subtle", className)}>{children}</div>;
}
