import { clsx } from "clsx";

export function Brand({ compact = false, inverse = false }: { compact?: boolean; inverse?: boolean }) {
  return <span className={clsx("inline-flex shrink-0 items-center gap-2.5", inverse ? "text-navigation-foreground" : "text-ink")}>
    <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden="true" fill="none">
      <path d="M5 11 20 3l15 8v18l-15 8-15-8V11Z" stroke="currentColor" strokeWidth="2" />
      <path d="M12 14h16M20 14v14M12 24l8 4 8-4" stroke="currentColor" strokeWidth="2.5" />
      <path d="M29 7v7" className="stroke-primary" strokeWidth="3" />
    </svg>
    {!compact && <span className="text-[25px] font-semibold leading-none">TES<span className={clsx("block pt-1 text-[10px] font-medium uppercase", inverse ? "text-navigation-muted" : "text-body")}>Trade · Escrow · Delivery</span></span>}
  </span>;
}