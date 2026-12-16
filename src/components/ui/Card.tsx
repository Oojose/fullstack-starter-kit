import { clsx } from "clsx";

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={clsx("min-w-0 rounded-[18px] border border-border/80 bg-surface p-4 shadow-subtle", className)}>{children}</div>;
}
