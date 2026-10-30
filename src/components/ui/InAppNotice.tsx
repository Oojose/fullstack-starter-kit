import { ShieldCheck } from "lucide-react";
import { clsx } from "clsx";

/**
 * The platform rule, said plainly wherever people agree or discuss something: TES holds the money and only TES's own record counts.
 * Mediators, the community panel and support look at messages, files and handover/tracking records recorded inside TES — including messages relayed through TES's own WhatsApp/Telegram bridge — not what was said directly on WhatsApp, SMS, e-mail or by phone.
 * Links to the public policy so the full wording is one tap away.
 */
export function InAppNotice({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <aside aria-label="Keep it in TES" className={clsx("flex gap-3 rounded-card border border-border bg-primary-subtle px-3.5 py-3", className)}>
      <ShieldCheck className="mt-0.5 h-[18px] w-[18px] shrink-0 text-primary" aria-hidden />
      <p className="text-[13px] leading-relaxed text-ink">
        <b>Keep everything in TES.</b>{" "}
        {compact
          ? "Only messages and files inside TES are considered if there's a disagreement."
          : "If there's a disagreement, mediators, the community panel and support only consider messages, files and records inside TES. Messages relayed through TES's WhatsApp/Telegram bridge count. Anything agreed directly outside TES (for example straight on WhatsApp, by phone, SMS or email) is not taken into account."}{" "}
        <a href="/funds-policy" target="_blank" rel="noopener" className="font-medium text-primary underline-offset-2 hover:underline">How funds are protected<span className="sr-only"> (opens in a new tab)</span></a>
      </p>
    </aside>
  );
}
