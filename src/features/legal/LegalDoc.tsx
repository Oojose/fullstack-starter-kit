import type { ReactNode } from "react";
import { PublicLayout } from "@/features/public/PublicLayout";
import { LEGAL } from "./config";

export interface Section { id: string; title: string; body: ReactNode }

/** One reading layout for every policy: a title, the date, a contents list and numbered sections. Comfortable line length, real headings, keyboard-friendly anchors. */
export function LegalDoc({ title, summary, sections, docTitle }: { title: string; summary: ReactNode; sections: Section[]; docTitle: string }) {
  if (typeof document !== "undefined") document.title = `${docTitle} · TES`;
  return (
    <PublicLayout>
      <article className="mx-auto w-full max-w-[1040px] px-5 py-12 sm:px-8 lg:py-16">
        <header className="max-w-[680px]">
          <p className="text-meta font-medium uppercase tracking-wide text-body">Legal</p>
          <h1 className="mt-2 !text-[32px] sm:!text-[40px] !leading-tight !tracking-tight">{title}</h1>
          <p className="mt-4 text-[16px] leading-relaxed text-ink">{summary}</p>
          <p className="mt-3 text-[13px] text-body">Version {LEGAL.version} · {LEGAL.reviewed ? "In effect from" : "Last updated"} {LEGAL.effective}</p>
          {!LEGAL.reviewed && <p role="note" className="mt-4 rounded-card border border-border bg-warning-subtle px-3.5 py-2.5 text-[13px] text-ink">This document is a working draft and is awaiting legal review. It describes how TES works today.</p>}
        </header>
        <div className="mt-10 grid gap-10 lg:grid-cols-[220px_minmax(0,680px)]">
          <nav aria-label="On this page" className="lg:sticky lg:top-6 lg:self-start">
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-body">On this page</p>
            <ol className="space-y-1.5 text-[13.5px]">
              {sections.map((s, i) => <li key={s.id}><a href={`#${s.id}`} className="text-body hover:text-ink hover:underline">{i + 1}. {s.title}</a></li>)}
            </ol>
          </nav>
          <div className="space-y-9 text-[15px] leading-[1.7] text-body [&_a]:font-medium [&_a]:text-primary [&_a:hover]:underline [&_b]:font-semibold [&_b]:text-ink [&_h3]:mb-1 [&_h3]:mt-5 [&_h3]:text-[15px] [&_li]:pl-1 [&_p+p]:mt-3 [&_table]:w-full [&_table]:text-[13.5px] [&_td]:border-t [&_td]:border-border [&_td]:py-2.5 [&_td]:pr-4 [&_td]:align-top [&_th]:pb-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-6">
                <h2 id={`${s.id}-h`} className="mb-2 !text-[20px]">{i + 1}. {s.title}</h2>
                {s.body}
              </section>
            ))}
          </div>
        </div>
      </article>
    </PublicLayout>
  );
}
