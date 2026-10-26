import { useSyncExternalStore } from "react";
import type { ToastKind } from "@/components/ui/Toast";

export interface ToastEntry { id: string; kind: ToastKind; message: string; actionLabel?: string; onAction?: () => void }

let toasts: ToastEntry[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function pushToast(kind: ToastKind, message: string, opts?: { actionLabel?: string; onAction?: () => void }) {
  const id = crypto.randomUUID();
  toasts = [...toasts, { id, kind, message, ...opts }];
  emit();
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); emit(); }, 4500);
}

export function useToasts() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => toasts
  );
}
