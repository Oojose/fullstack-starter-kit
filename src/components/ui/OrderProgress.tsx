import { clsx } from "clsx";
import { Check } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { orderProgress } from "@/lib/orderProgress";
import type { OrderStatus } from "@/types/domain";

/** The order's journey at a glance: done steps are green, the current one is ringed, the rest are grey. On a phone only the current step is named; from `sm` up every step is. */
export function OrderProgress({ status, termsAcceptedAt, viewer }: { status: OrderStatus; termsAcceptedAt?: string | null; viewer: "buyer" | "seller" | "agent" }) {
  const p = orderProgress({ status, termsAcceptedAt }, viewer);
  if (p.offTrack) return <p role="status" className={clsx("rounded-control px-3 py-2 text-[13px]", p.offTrack.danger ? "bg-danger-subtle text-danger" : "bg-canvas text-body")}>{p.offTrack.label}</p>;
  const current = p.steps.find((s) => s.state === "current");
  const doneCount = p.steps.filter((s) => s.state === "done").length;
  return (
    <Card className="space-y-3 p-4">
      <ol aria-label={`Order progress: ${doneCount} of ${p.steps.length} steps done`} className="flex">
        {p.steps.map((s, i) => (
          <li key={s.key} aria-current={s.state === "current" ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
            {i > 0 && <span aria-hidden className={clsx("absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2", s.state === "upcoming" ? "bg-border" : "bg-success")} />}
            <span aria-hidden className={clsx("relative z-[1] flex h-6 w-6 items-center justify-center rounded-full border-2 bg-surface", s.state === "done" && "border-success bg-success text-primary-foreground", s.state === "current" && "border-primary ring-[5px] ring-primary-subtle", s.state === "upcoming" && "border-border")}>
              {s.state === "done" ? <Check className="h-3.5 w-3.5" /> : s.state === "current" ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
            </span>
            <span className={clsx("px-0.5 text-[11.5px] leading-tight", s.state === "current" ? "font-semibold text-ink" : "text-body", s.state !== "current" && "sr-only sm:not-sr-only")}>{s.label}</span>
            <span className="sr-only">{s.state === "done" ? "done" : s.state === "current" ? "happening now" : "not yet"}</span>
          </li>
        ))}
      </ol>
      {(current || p.steps.every((s) => s.state === "done")) && (
        <p className="text-[13.5px]"><span className="font-semibold">{current ? current.label : "All done"}.</span> <span className="text-body">{current ? p.hint : "The money has been paid out."}</span></p>
      )}
    </Card>
  );
}
