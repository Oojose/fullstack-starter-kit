import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";

/** Errors don't apologize and are never vague. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-[18px] border border-danger/20 bg-danger-subtle/60 px-6 py-10 text-center">
      <AlertTriangle className="mb-3.5 h-7 w-7 text-danger" />
      <p className="mb-5 max-w-sm text-[14px] leading-relaxed text-body">{message}</p>
      {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
    </div>
  );
}
