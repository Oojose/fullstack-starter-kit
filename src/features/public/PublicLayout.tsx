import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@/lib/router-compat";
import { Brand } from "@/components/ui/Brand";

const LEGAL_LINKS = [
  { to: "/terms", label: "Terms" },
  { to: "/privacy", label: "Privacy" },
  { to: "/cookies", label: "Cookies" },
  { to: "/funds-policy", label: "Funds & refunds" },
];
const KEY = "tes.storage-notice.v1";

/** Shown once. TES only uses storage the site cannot work without, so this informs rather than asks; there is nothing to opt out of. */
function StorageNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => { try { setShow(localStorage.getItem(KEY) !== "1"); } catch { setShow(false); } }, []);
  if (!show) return null;
  return (
    <div role="region" aria-label="Storage notice" className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-xl items-center gap-3 rounded-card border border-border bg-surface p-3 shadow-subtle pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <p className="flex-1 text-[13px] text-body">TES stores only what it needs to keep you signed in and the app working. No advertising or tracking. <Link to="/cookies" className="font-medium text-primary hover:underline">Details</Link></p>
      <button type="button" onClick={() => { try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ } setShow(false); }} className="min-h-9 shrink-0 rounded-control border border-border px-3 text-[13px] font-medium text-ink hover:bg-canvas">Got it</button>
    </div>
  );
}

/** Header and footer for pages anyone can open (landing, policies). The signed-in app has its own shell. */
export function PublicLayout({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface pt-[env(safe-area-inset-top,0px)]">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">Skip to content</a>
      <header className={dark ? "border-b border-navigation-border bg-navigation text-navigation-foreground" : "border-b border-border bg-surface"}>
        <div className="mx-auto flex h-16 w-full max-w-[1240px] items-center justify-between gap-4 px-5 sm:px-8">
          <Link to="/" aria-label="TES home"><Brand inverse={dark} /></Link>
          <nav aria-label="Account" className="flex items-center gap-2">
            <Link to="/sign-in" className={`inline-flex min-h-10 items-center rounded-control px-3 text-[14px] font-medium ${dark ? "text-navigation-foreground hover:bg-navigation-active" : "text-ink hover:bg-canvas"}`}>Sign in</Link>
            <Link to="/sign-up" className="inline-flex min-h-10 items-center rounded-control bg-primary px-4 text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover">Get started</Link>
          </nav>
        </div>
      </header>
      <main id="content" className="flex-1">{children}</main>
      <footer className="border-t border-border bg-canvas">
        <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-8 px-5 py-12 sm:px-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-xs"><Brand /><p className="mt-3 text-[13px] text-body">Payment is handled by the provider shown on each order. TES keeps the agreement, payment status and handover record together; it does not sell goods.</p></div>
          <nav aria-label="Legal" className="grid grid-cols-2 gap-x-10 gap-y-2 text-[13.5px]">
            {LEGAL_LINKS.map((l) => <Link key={l.to} to={l.to} className="text-body hover:text-ink hover:underline">{l.label}</Link>)}
            <Link to="/sign-in" className="text-body hover:text-ink hover:underline">Sign in</Link>
            <Link to="/sign-up" className="text-body hover:text-ink hover:underline">Create account</Link>
          </nav>
        </div>
        <p className="border-t border-border px-5 py-4 text-center text-[12px] text-body">© TES. All rights reserved.</p>
      </footer>
      <StorageNotice />
    </div>
  );
}
