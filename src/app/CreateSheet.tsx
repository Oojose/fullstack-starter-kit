import { useEffect, useRef } from "react";
import { Link, useLocation } from "@/lib/router-compat";
import { ChevronRight, X } from "lucide-react";
import type { CreateAction } from "@/app/nav";

/** What the middle "Create" button opens: a few ways to start something, the first being the one TES exists for. A native <dialog>: focus is trapped, Esc and the X close it. */
export function CreateSheet({ open, onClose, actions }: { open: boolean; onClose: () => void; actions: CreateAction[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  useEffect(() => { onClose(); }, [pathname]);   // going anywhere closes it
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="create-h"
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl border-0 bg-surface p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] text-ink backdrop:bg-navigation/60 sm:m-auto sm:max-w-md sm:rounded-card">
      <div className="mb-1 flex items-center justify-between px-2">
        <h2 id="create-h" className="text-[15px]">Create</h2>
        <button onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-control hover:bg-canvas"><X className="h-4 w-4" aria-hidden /></button>
      </div>
      <ul>
        {actions.map((a, i) => (
          <li key={a.href}>
            <Link to={a.href} className={i === 0 ? "mb-1 flex min-h-14 items-center gap-3 rounded-control bg-primary px-3 text-primary-foreground" : "flex min-h-14 items-center gap-3 rounded-control px-3 hover:bg-canvas"}>
              <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-semibold">{a.label}</span><span className={i === 0 ? "block text-[12.5px] opacity-80" : "block text-[12.5px] text-body"}>{a.hint}</span></span>
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
