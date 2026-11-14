import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, Navigate, Link, useNavigate, useLocation } from "@/lib/router-compat";
import { Search, Bell, LogOut } from "lucide-react";
import { clsx } from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NAV_BY_ROLE, ROLE_LABEL, groupedNav, createActions, mobileTabs } from "@/app/nav";
import { MobileTabBar } from "@/app/MobileTabBar";
import { CreateSheet } from "@/app/CreateSheet";
import { PullIndicator } from "@/components/ui/PullIndicator";
import { usePullToRefresh } from "@/lib/pullToRefresh";
import { useRole } from "@/app/RoleContext";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ToastHost } from "@/app/ToastHost";
import { CommandPalette } from "@/app/CommandPalette";
import { notificationsRepository, adminRepository, profilesRepository, messagesRepository } from "@/lib/repositories";
import { useRealtimeNotifications } from "@/lib/realtime/hooks";
import { routeBase } from "@/app/nav";
import { RoleSwitcher } from "@/components/ui/RoleSwitcher";
import { Brand } from "@/components/ui/Brand";
import { useOutboxFlusher } from "@/lib/useOutbox";
import { useOnboardingAutoOpen } from "@/features/onboarding/useOnboarding";

/**
 * One shell component, but each role gets its own nav set and its own routes — this
 * is a buyer app, a seller app and a transporter app sharing a component library, not a
 * single generic dashboard with a role switch. No company/org switcher: an account
 * has one identity, not a tenant to pick.
 *
 * UX: skip link, Ctrl/Cmd+K jump-to, live unread bell, account menu with sign-out,
 * and a mobile "More" sheet so no destination is unreachable on a phone.
 */
export function AppShell() {
  const { role, signOut, loading, profileError, retryProfile, userId } = useRole();
  useOutboxFlusher();
  useOnboardingAutoOpen();
  const me = useQuery({ queryKey: ["me", userId], queryFn: () => profilesRepository.me(), staleTime: 5 * 60_000, enabled: Boolean(userId) });
  const shownName = me.data?.displayName || (role ? ROLE_LABEL[role] : "");
  const navigate = useNavigate();
  const location = useLocation();
  const [palette, setPalette] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const qc = useQueryClient();
  const { pull, refreshing } = usePullToRefresh(useCallback(() => qc.refetchQueries({ type: "active" }), [qc]));   // swipe down on a phone refreshes what is on screen

  const { data: notifications } = useQuery({ queryKey: ["notifications"], queryFn: () => notificationsRepository.list(), enabled: Boolean(role) });
  useRealtimeNotifications();
  const { data: isAdmin } = useQuery({ queryKey: ["is-admin"], queryFn: () => adminRepository.isAdmin(), enabled: Boolean(role) });
  const unread = (notifications ?? []).filter((n) => !n.readAt).length;
  useEffect(() => { messagesRepository.markDelivered().catch(() => { /* ticks are a courtesy */ }); }, [unread]);   // this app has received what was sent to me: the sender gets a second tick

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);
  // On a new screen: close menus and move focus to the content (screen readers and keyboards). Scroll is handled by the router: a new screen starts at the top, and Back returns to where you were.
  useEffect(() => { setMenuOpen(false); mainRef.current?.focus({ preventScroll: true }); }, [location.pathname]);

  if (!role && loading) return <div className="flex min-h-screen items-center justify-center bg-canvas p-6"><Skeleton className="h-8 w-40" /></div>;
  if (!role && profileError) return <div className="flex min-h-screen items-center justify-center bg-canvas p-6"><div className="w-full max-w-md"><ErrorState message={profileError} onRetry={() => void retryProfile()} /></div></div>;
  if (!role) return <Navigate to={"/sign-in"} replace />;
  const navItems = NAV_BY_ROLE[role];
  const tabs = mobileTabs(role);
  const quickActions = createActions(role);

  const handleSignOut = async () => { await signOut(); navigate("/sign-in"); };
  const inboxHref = `/${routeBase(role)}/inbox`;

  return (
    <div className="min-h-screen bg-canvas pt-[env(safe-area-inset-top,0px)] lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">Skip to content</a>

      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-navigation-border bg-navigation text-navigation-foreground lg:flex lg:flex-col">
        <div className="flex h-16 items-center gap-2 border-b border-navigation-border px-5">
          <Brand inverse />
          <span className="ml-auto rounded-full bg-navigation-active px-2 py-0.5 text-[11px] font-medium text-navigation-muted">{ROLE_LABEL[role]}</span>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Primary">
          {groupedNav(navItems).map((g, gi) => (
            <div key={g.group} role="group" aria-labelledby={`nav-g-${g.group}`} className={gi > 0 ? "mt-5" : ""}>
              <p id={`nav-g-${g.group}`} className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-navigation-muted">{g.label}</p>
              <div className="space-y-0.5">
                {g.items.map((item) => (
                  <NavLink key={item.href} to={item.href}
                    className={({ isActive }) => clsx("flex min-h-10 items-center gap-3 rounded-control px-3 py-2 text-[13px] font-medium transition-colors duration-local",
                      isActive ? "bg-navigation-active text-navigation-foreground shadow-[inset_2px_0_0_0_var(--color-accent-on-dark)]" : "text-navigation-muted hover:bg-navigation-active hover:text-navigation-foreground")}>
                    <item.icon className="h-[18px] w-[18px]" aria-hidden />
                    <span className="flex-1">{item.label}</span>
                    {item.label === "Inbox" && unread > 0 && <span className="rounded-full bg-accent-on-dark px-1.5 text-[11px] font-semibold text-navigation" aria-label={`${unread} unread`}>{unread}</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-3 gap-y-1 border-t border-navigation-active px-4 py-3 text-[11.5px] text-navigation-muted">
          <a href="/terms" target="_blank" rel="noopener" className="hover:text-navigation-foreground hover:underline">Terms</a>
          <a href="/privacy" target="_blank" rel="noopener" className="hover:text-navigation-foreground hover:underline">Privacy</a>
          <a href="/funds-policy" target="_blank" rel="noopener" className="hover:text-navigation-foreground hover:underline">Funds &amp; refunds</a>
        </nav>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-surface/95 px-4 shadow-[0_1px_0_rgb(0_0_0_/_0.02)] backdrop-blur-xl lg:px-8">
          <span className="flex items-center gap-2 lg:hidden"><Brand compact /><span className="max-w-[40vw] truncate text-[13px] font-semibold text-ink">{shownName}</span></span>
          <button onClick={() => setPalette(true)} aria-label="Jump to a page (Ctrl+K)"
            className="hidden min-h-10 items-center gap-2 rounded-control border border-border bg-canvas px-3 text-[13px] text-body hover:border-primary/40 md:flex md:w-72">
            <Search className="h-4 w-4" aria-hidden /><span className="flex-1 text-left">Jump to…</span>
            <kbd className="rounded border border-border bg-surface px-1.5 text-[11px]">Ctrl K</kbd>
          </button>
          <div className="flex-1" />
          {quickActions.slice(0, 1).map((a) => (
            <Link key={a.href} to={a.href} className="hidden min-h-9 items-center rounded-control bg-primary px-3.5 text-[13.5px] font-medium text-primary-foreground hover:bg-primary-hover sm:inline-flex">{a.label}</Link>
          ))}
          <button onClick={() => setPalette(true)} aria-label="Jump to a page" className="rounded-control p-2.5 hover:bg-canvas md:hidden"><Search className="h-[18px] w-[18px] text-body" /></button>
          <Link to={inboxHref} aria-label={unread > 0 ? `Inbox, ${unread} unread` : "Inbox"} className="relative rounded-control p-2.5 hover:bg-canvas">
            <Bell className="h-[18px] w-[18px] text-body" />
            {unread > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-primary-foreground">{unread > 9 ? "9+" : unread}</span>}
          </Link>
          <div className="relative" ref={menuRef}>
            <button onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Account menu"
              className="h-9 w-9 rounded-full bg-primary-subtle text-center text-[13px] font-semibold text-primary">{(shownName || "?")[0]}</button>
            {menuOpen && (
              <div role="menu" className="absolute right-0 top-11 w-60 rounded-card border border-border bg-surface p-1.5 shadow-lg">
                <p className="px-3 py-1.5 text-[12px] text-body">Signed in as <b className="text-ink">{shownName}</b> · {ROLE_LABEL[role]}</p>
                <RoleSwitcher onDone={() => setMenuOpen(false)} />
                <Link role="menuitem" to={`/${routeBase(role)}/settings`} className="flex min-h-10 items-center rounded-control px-3 text-[13.5px] hover:bg-canvas">Settings</Link>
                {isAdmin && <Link role="menuitem" to="/admin" className="flex min-h-10 items-center rounded-control px-3 text-[13.5px] hover:bg-canvas">Admin console</Link>}
                <button role="menuitem" onClick={handleSignOut} className="flex min-h-10 w-full items-center gap-2 rounded-control px-3 text-left text-[13.5px] text-danger hover:bg-danger-subtle"><LogOut className="h-4 w-4" aria-hidden />Sign out</button>
              </div>
            )}
          </div>
        </header>

        <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-28 pt-6 outline-none sm:px-6 lg:px-10 lg:pb-10 lg:pt-8"><Outlet /></main>
      </div>

      <PullIndicator pull={pull} refreshing={refreshing} />
      <MobileTabBar tabs={tabs} unread={unread} onCreate={() => setCreateOpen(true)} />
      <CreateSheet open={createOpen} onClose={() => setCreateOpen(false)} actions={quickActions} />

      <CommandPalette open={palette} onClose={() => setPalette(false)} items={navItems} extra={[...quickActions, { label: "Set-up guide", href: `/${routeBase(role)}/welcome` }, ...(isAdmin ? [{ label: "Admin console", href: "/admin" }] : [])]} />
      <ToastHost />
    </div>
  );
}
