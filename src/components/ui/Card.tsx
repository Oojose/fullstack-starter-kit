import { clsx } from "clsx";

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={clsx("min-w-0 rounded-[16px] border border-border bg-surface p-5 shadow-subtle", className)}>{children}</div>;
}
