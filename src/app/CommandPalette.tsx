import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { Search, CornerDownLeft } from "lucide-react";
import type { NavItem } from "@/app/nav";

interface Props { open: boolean; onClose: () => void; items: NavItem[]; extra?: { label: string; href: string }[] }

/** Real "jump to" palette (Ctrl/Cmd+K) — replaces the old non-functional search box. */
export function CommandPalette({ open, onClose, items, extra = [] }: Props) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const all = useMemo(() => [...items.map((i) => ({ label: i.label, href: i.href })), ...extra], [items, extra]);
  const results = all.filter((r) => r.label.toLowerCase().includes(q.trim().toLowerCase()));

  useEffect(() => { if (open) { setQ(""); setIdx(0); setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);
  useEffect(() => setIdx(0), [q]);
  if (!open) return null;

  const go = (href: string) => { onClose(); navigate(href); };
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-navigation/60 px-4 pt-[15vh]" onMouseDown={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Jump to" onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-card border border-border bg-surface shadow-xl">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 text-body" aria-hidden />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jump to a page…" aria-label="Jump to a page"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, results.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
              else if (e.key === "Enter" && results[idx]) go(results[idx].href);
            }}
            className="min-h-12 flex-1 bg-transparent text-[14px] outline-none" />
        </div>
        <ul className="max-h-72 overflow-auto p-1.5" role="listbox">
          {results.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-body">Nothing matches “{q}”.</li>}
          {results.map((r, i) => (
            <li key={r.href} role="option" aria-selected={i === idx}>
              <button onClick={() => go(r.href)} onMouseEnter={() => setIdx(i)}
                className={`flex min-h-10 w-full items-center justify-between rounded-control px-3 text-left text-[13.5px] ${i === idx ? "bg-primary-subtle text-primary" : "text-ink"}`}>
                {r.label}{i === idx && <CornerDownLeft className="h-3.5 w-3.5" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
