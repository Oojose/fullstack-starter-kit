import { clsx } from "clsx";

export type StatusTone = "neutral" | "pending" | "active" | "success" | "warning" | "danger" | "info";

const TONE: Record<StatusTone, string> = {
  neutral: "bg-canvas text-body border-border",
  pending: "bg-warning/10 text-warning border-warning/20",
  active: "bg-primary-subtle text-primary border-primary/20",
  success: "bg-success/10 text-success border-success/20",
  warning: "bg-warning/10 text-warning border-warning/20",
  danger: "bg-danger/10 text-danger border-danger/20",
  info: "bg-primary-subtle text-primary border-primary/20",
};

/** §23: Neutral, pending, active, success, warning, danger, informational. */
export function StatusBadge({ tone = "neutral", children }: { tone?: StatusTone; children: React.ReactNode }) {
  return (
    <span className={clsx("inline-flex items-center rounded-full border px-2.5 py-1 text-[11.5px] font-semibold tracking-[0.005em]", TONE[tone])}>
      {children}
    </span>
  );
}
