import type { ReactNode } from "react";

/** Consistent page introduction: clear hierarchy, concise context and one obvious action area. */
export function ScreenHeader({ eyebrow, title, description, children }: { eyebrow: string; title: ReactNode; description: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col justify-between gap-4 border-b border-border/80 pb-5 sm:flex-row sm:items-end sm:pb-6">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">{eyebrow}</p>
        <h1 className="mt-2 !text-[27px] !font-semibold !leading-[1.12] !tracking-[-0.04em] sm:!text-[32px]">{title}</h1>
        <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-body">{description}</p>
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
