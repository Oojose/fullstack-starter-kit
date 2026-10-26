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
    <div className="flex flex-col items-center rounded-card border border-dashed border-border bg-surface px-6 py-12 text-center">
      <Icon className="mb-3 h-8 w-8 text-body/50" />
      <h2 className="mb-1 text-[15px]">{title}</h2>
      <p className="mb-4 max-w-sm text-[13.5px] text-body">{description}</p>
      {actionLabel && onAction && (
        <Button variant="primary" onClick={onAction}>{actionLabel}</Button>
      )}
    </div>
  );
}
