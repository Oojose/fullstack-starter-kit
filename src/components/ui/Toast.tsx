import { CheckCircle2, Info, AlertTriangle, XCircle } from "lucide-react";
import { clsx } from "clsx";

export type ToastKind = "success" | "info" | "warning" | "error";

const ICON = { success: CheckCircle2, info: Info, warning: AlertTriangle, error: XCircle };
const TONE = {
  success: "border-success/20 bg-success/5 text-success",
  info: "border-primary/20 bg-primary-subtle text-primary",
  warning: "border-warning/20 bg-warning/5 text-warning",
  error: "border-danger/20 bg-danger/5 text-danger",
};

/** §23: Success, info, warning, error, action available. */
export function Toast({ kind, message, actionLabel, onAction }: { kind: ToastKind; message: string; actionLabel?: string; onAction?: () => void }) {
  const Icon = ICON[kind];
  return (
    <div className={clsx("flex items-center gap-2.5 rounded-[14px] border px-4 py-3 text-[13.5px] font-medium shadow-subtle", TONE[kind])}>
      <Icon className="h-[18px] w-[18px] shrink-0" />
      <span className="flex-1 text-ink">{message}</span>
      {actionLabel && (
        <button onClick={onAction} className="rounded-full px-2 py-1 font-semibold underline underline-offset-2 hover:bg-surface/50">{actionLabel}</button>
      )}
    </div>
  );
}
