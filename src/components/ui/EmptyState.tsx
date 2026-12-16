import type { ComponentType } from "react";
import { Button } from "@/components/ui/Button";

interface Props {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

/**
 * §3: "an empty screen is an invitation to act" — never a bare "no data" message.
 */
export function EmptyState({ icon: Icon, title, description, actionLabel, onAction }: Props) {
  return (
    <div className="flex flex-col items-center rounded-[20px] border border-border/80 bg-surface px-6 py-14 shadow-subtle text-center">
      <Icon className="mb-4 h-9 w-9 text-body/45" />
      <h2 className="mb-1.5 text-[16px] font-semibold tracking-tight text-ink">{title}</h2>
      <p className="mb-5 max-w-sm text-[14px] leading-relaxed text-body">{description}</p>
      {actionLabel && onAction && (
        <Button variant="primary" onClick={onAction}>{actionLabel}</Button>
      )}
    </div>
  );
}
