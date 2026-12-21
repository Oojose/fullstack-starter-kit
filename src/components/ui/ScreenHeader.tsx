import type { ReactNode } from "react";

/** Shared page introduction: consistent hierarchy, readable measure and a clear action area. */
export function ScreenHeader({ eyebrow, title, description, children }: { eyebrow: string; title: ReactNode; description: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col justify-between gap-5 border-b border-border/75 pb-6 sm:flex-row sm:items-end sm:gap-8 sm:pb-7">
      <div className="min-w-0 max-w-3xl">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.15em] text-primary">{eyebrow}</p>
        <h1 className="mt-2 !text-[28px] !font-semibold !leading-[1.1] !tracking-[-0.045em] sm:!text-[34px]">{title}</h1>
        <p className="mt-2.5 max-w-2xl text-[13.5px] leading-[1.7] text-body sm:text-[14px]">{description}</p>
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
