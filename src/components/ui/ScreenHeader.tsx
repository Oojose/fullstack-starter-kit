import type { ReactNode } from "react";

export function ScreenHeader({ eyebrow, title, description, children }: { eyebrow: string; title: ReactNode; description: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col justify-between gap-4 rounded-[18px] border border-border bg-surface px-4 py-5 shadow-subtle sm:flex-row sm:items-end sm:px-6">
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">{eyebrow}</p>
        <h1 className="mt-1.5 !text-[25px] !font-semibold !leading-tight !tracking-[-0.035em] sm:!text-[29px]">{title}</h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-body sm:text-[13.5px]">{description}</p>
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
