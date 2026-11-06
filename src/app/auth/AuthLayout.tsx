import type { ReactNode } from "react";
import { ShieldCheck, Truck, Landmark } from "lucide-react";
import { Brand } from "@/components/ui/Brand";
import { ToastHost } from "@/app/ToastHost";

const POINTS = [
  { icon: ShieldCheck, title: "Protected payments", text: "Money is held in escrow until the order is delivered and accepted." },
  { icon: Truck, title: "Tracked delivery", text: "Follow every handover from pickup to the buyer's door." },
  { icon: Landmark, title: "Bank payouts", text: "Withdraw what you've earned to your own verified bank account." },
];

/** Split screen: a dark brand panel (desktop) and a focused form column. One column on phones. */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-surface pt-[env(safe-area-inset-top,0px)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="hidden flex-col justify-between bg-navigation p-10 text-navigation-foreground lg:flex xl:p-14">
        <Brand inverse />
        <div className="max-w-md">
          <h2 className="!text-[30px] !font-semibold !leading-tight !tracking-tight !text-navigation-foreground">Trade, escrow and delivery in one workspace.</h2>
          <ul className="mt-10 space-y-6">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-4">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-navigation-active"><p.icon className="h-[18px] w-[18px] text-accent-on-dark" aria-hidden /></span>
                <span><span className="block text-[14px] font-semibold">{p.title}</span><span className="mt-0.5 block text-[13px] text-navigation-muted">{p.text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-meta text-navigation-muted">© TES. All rights reserved.</p>
      </aside>
      <div className="flex min-h-screen flex-col">
        <header className="flex h-16 items-center px-5 sm:px-8 lg:hidden"><Brand /></header>
        <main className="flex flex-1 items-start justify-center px-5 pb-12 pt-8 sm:px-8 lg:items-center lg:pt-0">
          <div className="w-full max-w-[400px]">
            <h1>{title}</h1>
            {subtitle && <p className="mt-2 text-[14px] text-body">{subtitle}</p>}
            <div className="mt-7">{children}</div>
            <nav aria-label="Legal" className="mt-10 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-body">
              <a href="/terms" className="hover:text-ink hover:underline">Terms</a><a href="/privacy" className="hover:text-ink hover:underline">Privacy</a><a href="/cookies" className="hover:text-ink hover:underline">Cookies</a><a href="/funds-policy" className="hover:text-ink hover:underline">Funds &amp; refunds</a>
            </nav>
          </div>
        </main>
      </div>
      <ToastHost />
    </div>
  );
}
