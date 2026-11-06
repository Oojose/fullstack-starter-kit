import { clsx } from "clsx";

/**
 * TES mark: a tile holding a "T" whose crossbar is split in two (trade between two parties) over a green block at the foot of the stem (funds held
 * in escrow until delivery). Colours come from design tokens, so it is correct on light, dark and on the dark navigation rail (`inverse`).
 */
export function Brand({ compact = false, inverse = false, tagline = false, className }: { compact?: boolean; inverse?: boolean; tagline?: boolean; className?: string }) {
  return (
    <span className={clsx("inline-flex shrink-0 items-center gap-2.5", inverse ? "text-navigation-foreground" : "text-ink", className)}>
      <svg viewBox="0 0 64 64" className="h-8 w-8" role="img" aria-label={compact ? "TES" : undefined} aria-hidden={compact ? undefined : true}>
        <rect x="4" y="4" width="56" height="56" rx="8" fill="currentColor" />
        <path d="M14 17h16v7H14zM34 17h16v7H34zM28.5 24h7v16h-7z" style={{ fill: inverse ? "var(--color-navigation)" : "var(--color-surface)" }} />
        <path d="M28.5 43h7v7h-7z" style={{ fill: inverse ? "var(--color-accent-on-dark)" : "var(--color-primary)" }} />
      </svg>
      {!compact && (
        <span className="leading-none">
          <span className="block text-[19px] font-bold tracking-[0.06em]">TES</span>
          {tagline && <span className={clsx("mt-1 block text-[10px] font-medium uppercase tracking-[0.12em]", inverse ? "text-navigation-muted" : "text-body")}>Trade · Escrow · Delivery</span>}
        </span>
      )}
    </span>
  );
}
