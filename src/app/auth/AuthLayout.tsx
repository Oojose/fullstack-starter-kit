import type { ReactNode } from "react";
import { ShieldCheck, Truck, Landmark, Sparkles } from "lucide-react";
import { Brand } from "@/components/ui/Brand";
import { ToastHost } from "@/app/ToastHost";

const POINTS = [
  { icon: ShieldCheck, title: "Protected payments", text: "Money follows the order's escrow and release process." },
  { icon: Truck, title: "Tracked delivery", text: "Follow each handover from pickup through confirmation." },
  { icon: Landmark, title: "Clear earnings", text: "See your balance and verified withdrawal details in one place." },
];

/** Split screen: a calm brand panel and a focused form column. One column on phones. */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas pt-[env(safe-area-inset-top,0px)] lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="relative hidden min-h-screen flex-col justify-between overflow-hidden border-r border-border bg-surface p-10 text-ink lg:flex xl:p-14">
        <div aria-hidden className="pointer-events-none absolute -right-32 top-1/4 h-[480px] w-[480px] rounded-full border border-navigation-border/70" />
        <div aria-hidden className="pointer-events-none absolute -right-16 top-1/3 h-72 w-72 rounded-full bg-primary/15 blur-3xl" />
        <div className="relative"><Brand inverse /></div>
        <div className="relative max-w-lg">
          <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-on-dark"><Sparkles className="h-3.5 w-3.5" />A clearer way to trade</p>
          <h2 className="mt-5 !text-[38px] !font-semibold !leading-[1.08] !tracking-[-0.04em] !text-navigation-foreground xl:!text-[46px]">Your work. Your people. One trusted record.</h2>
          <p className="mt-5 max-w-md text-[14px] leading-[1.8] text-navigation-muted">TES brings the order, payment status, messages and delivery steps together so everyone knows where things stand.</p>
          <ul className="mt-10 space-y-5">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-4">
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-navigation-border bg-navigation-active"><p.icon className="h-[18px] w-[18px] text-accent-on-dark" aria-hidden /></span>
                <span><span className="block text-[14px] font-semibold">{p.title}</span><span className="mt-1 block max-w-sm text-[12.5px] leading-relaxed text-navigation-muted">{p.text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-meta text-navigation-muted">© TES. All rights reserved.</p>
      </aside>
      <div className="flex min-h-screen flex-col bg-surface">
        <header className="flex h-16 items-center justify-between px-5 sm:px-8 lg:hidden"><Brand /><span className="text-[11px] font-medium text-body">Secure workspace</span></header>
        <main className="flex flex-1 items-start justify-center px-5 pb-12 pt-8 sm:px-8 lg:items-center lg:px-12 lg:py-12">
          <div className="w-full max-w-[420px]">
            <h1 className="!text-[28px] !tracking-[-0.03em] sm:!text-[32px]">{title}</h1>
            {subtitle && <p className="mt-2 text-[14px] leading-relaxed text-body">{subtitle}</p>}
            <div className="mt-7">{children}</div>
            <nav aria-label="Legal" className="mt-10 flex flex-wrap gap-x-5 gap-y-2 text-[12px] text-body">
              <a href="/terms" className="hover:text-ink hover:underline">Terms</a><a href="/privacy" className="hover:text-ink hover:underline">Privacy</a><a href="/cookies" className="hover:text-ink hover:underline">Cookies</a><a href="/funds-policy" className="hover:text-ink hover:underline">Funds &amp; refunds</a>
            </nav>
          </div>
        </main>
      </div>
      <ToastHost />
    </div>
  );
}
