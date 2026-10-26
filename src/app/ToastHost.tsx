import { Toast } from "@/components/ui/Toast";
import { useToasts } from "@/lib/toast-store";

/** Fixed stack, above the mobile bottom nav's safe-area padding. */
export function ToastHost() {
  const toasts = useToasts();
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] z-30 flex flex-col items-center gap-2 px-4 lg:bottom-4">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto w-full max-w-sm">
          <Toast kind={t.kind} message={t.message} actionLabel={t.actionLabel} onAction={t.onAction} />
        </div>
      ))}
    </div>
  );
}
