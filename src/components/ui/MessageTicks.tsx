import { Check, CheckCheck, CircleAlert } from "lucide-react";
import { TICK_LABEL, type TickState } from "@/lib/ticks";

/** The ticks under a message you sent. Green means they have read it; the words are there for screen readers, never colour alone. */
export function MessageTicks({ state }: { state: TickState }) {
  if (state === "none") return null;
  const cls = "h-3.5 w-3.5";
  return (
    <span className="inline-flex items-center align-middle" title={TICK_LABEL[state]}>
      {state === "failed" ? <CircleAlert className={`${cls} text-danger`} aria-hidden /> : state === "sent" ? <Check className={`${cls} text-body`} aria-hidden /> : <CheckCheck className={`${cls} ${state === "read" ? "text-success" : "text-body"}`} aria-hidden />}
      <span className="sr-only">{TICK_LABEL[state]}</span>
    </span>
  );
}
