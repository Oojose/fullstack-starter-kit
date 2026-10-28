import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, Navigate, Link, useNavigate, useLocation } from "@/lib/router-compat";
import { Search, Bell, MoreHorizontal, LogOut, X } from "lucide-react";
import { clsx } from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NAV_BY_ROLE, ROLE_LABEL } from "@/app/nav";
import { useRole } from "@/app/RoleContext";
import { ToastHost } from "@/app/ToastHost";
import { CommandPalette } from "@/app/CommandPalette";
import { isProductionMode } from "@/lib/app-mode";
import { notificationsRepository, adminRepository } from "@/lib/repositories";
import { useRealtimeNotifications } from "@/lib/realtime/hooks";
import { onDemoChange } from "@/lib/mock-db";
import { routeBase } from "@/app/nav";
import { Brand } from "@/components/ui/Brand";
import { Button } from "@/components/ui/Button";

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
  const { role, signOut, persona } = useRole();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [palette, setPalette] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  const { data: notifications } = useQuery({ queryKey: ["notifications"], queryFn: () => notificationsRepository.list(), enabled: Boolean(role) });
  useRealtimeNotifications();
  const { data: isAdmin } = useQuery({ queryKey: ["is-admin"], queryFn: () => adminRepository.isAdmin(), enabled: Boolean(role) });
  const unread = (notifications ?? []).filter((n) => !n.readAt).length;

  // Demo: another tab changed the shared store → refetch everything so this tab shows it live.
  useEffect(() => (isProductionMode ? undefined : onDemoChange(() => { qc.invalidateQueries(); })), [qc]);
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
  // Close overlays and reset scroll/focus when the route changes (screen-reader + keyboard friendly).
  useEffect(() => { setMoreOpen(false); setMenuOpen(false); window.scrollTo(0, 0); mainRef.current?.focus({ preventScroll: true }); }, [location.pathname]);

  if (!role) return <Navigate to={isProductionMode ? "/sign-in" : "/"} replace />;
  const navItems = NAV_BY_ROLE[role];
  const mobileItems = navItems.filter((i) => i.mobilePrimary).slice(0, 4);
  const overflowItems = navItems.filter((i) => !mobileItems.includes(i));
  const quickActions =
    role === "buyer" ? [{ label: "New order", href: "/buyer/orders/new" }, { label: "Propose a deal", href: "/buyer/deals/new" }, { label: "Request a Sourcer", href: "/buyer/sourcing/new" }]
    : role === "seller" ? [{ label: "Propose a deal", href: "/seller/deals/new" }, { label: "Request a Sourcer", href: "/seller/sourcing/new" }]
    : role === "agent" ? [{ label: "Propose a deal", href: "/transporter/deals/new" }, { label: "Request a Sourcer", href: "/transporter/sourcing/new" }]
    : [];

  const handleSignOut = async () => { await signOut(); navigate(isProductionMode ? "/sign-in" : "/", { replace: true }); };
  const inboxHref = `/${routeBase(role)}/inbox`;

  return (
    <div className="min-h-screen bg-canvas pb-[env(safe-area-inset-bottom,0px)] pt-[env(safe-area-inset-top,0px)] lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">Skip to content</a>

      <aside className="hidden w-60 shrink-0 bg-navigation text-navigation-foreground lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex h-24 items-center px-5">
          <Brand inverse />
        </div>
        <p className="px-6 pb-3 text-[11px] font-medium uppercase text-navigation-muted">{ROLE_LABEL[role]} workspace</p>
        <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 py-2" aria-label="Primary">
          {navItems.map((item) => (
            <NavLink key={item.href} to={item.href}
              className={({ isActive }) => clsx("flex items-center gap-2.5 rounded-control px-3 py-2 text-[13.5px] font-medium transition-colors duration-local",
                isActive ? "bg-navigation-active text-navigation-foreground" : "text-navigation-muted hover:bg-navigation-active hover:text-navigation-foreground")}>
              <item.icon className="h-[18px] w-[18px]" />
              <span className="flex-1">{item.label}</span>
              {item.label === "Inbox" && unread > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{unread}</span>}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur lg:px-6">
          <span className="lg:hidden"><Brand compact /></span>
          <Button variant="secondary" onClick={() => setPalette(true)} aria-label="Jump to a page"
            className="hidden min-h-10 items-center gap-2 rounded-control border border-border bg-canvas px-3 text-[13px] text-body hover:border-primary/40 md:flex md:w-72">
            <Search className="h-4 w-4" aria-hidden /><span className="flex-1 text-left">Jump to…</span>
          </Button>
          <div className="flex-1" />
          {quickActions.slice(0, 1).map((a) => (
            <Link key={a.href} to={a.href} className="hidden min-h-11 items-center rounded-control bg-primary px-3.5 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover sm:inline-flex">{a.label}</Link>
          ))}
          <Button variant="ghost" onClick={() => setPalette(true)} aria-label="Jump to a page" className="p-2.5 md:hidden"><Search className="h-[18px] w-[18px]" /></Button>
          <Link to={inboxHref} aria-label={unread > 0 ? `Inbox, ${unread} unread` : "Inbox"} className="relative rounded-control p-2.5 hover:bg-canvas">
            <Bell className="h-[18px] w-[18px] text-body" />
            {unread > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-primary-foreground">{unread > 9 ? "9+" : unread}</span>}
          </Link>
          <div className="relative" ref={menuRef}>
            <Button variant="ghost" onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Account menu"
              className="h-11 w-11 rounded-full bg-primary-subtle p-0 text-[13px] font-semibold text-primary">{(persona?.name ?? ROLE_LABEL[role])[0]}</Button>
            {menuOpen && (
              <div role="menu" className="absolute right-0 top-11 w-48 rounded-card border border-border bg-surface p-1.5 shadow-lg">
                <p className="px-3 py-1.5 text-[12px] text-body">Signed in as <b className="text-ink">{persona?.name ?? ROLE_LABEL[role]}</b> · {ROLE_LABEL[role]}</p>
                {role !== "sourcer" && <Link role="menuitem" to={`/${routeBase(role)}/settings`} className="flex min-h-10 items-center rounded-control px-3 text-[13.5px] hover:bg-canvas">Settings</Link>}
                {isAdmin && <Link role="menuitem" to="/admin" className="flex min-h-10 items-center rounded-control px-3 text-[13.5px] hover:bg-canvas">Admin console</Link>}
                {!isProductionMode && <Button variant="ghost" role="menuitem" onClick={handleSignOut} className="w-full justify-start">Switch person</Button>}
                <Button variant="ghost" role="menuitem" onClick={handleSignOut} className="w-full justify-start text-danger hover:bg-danger-subtle"><LogOut className="h-4 w-4" aria-hidden />Sign out</Button>
              </div>
            )}
          </div>
        </header>

        <main id="main" ref={mainRef} tabIndex={-1} className="min-w-0 flex-1 px-4 pb-24 pt-5 outline-none lg:px-8 lg:pb-8 lg:pt-8"><Outlet /></main>
      </div>

      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-10 flex border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur lg:hidden">
        {mobileItems.map((item) => (
          <NavLink key={item.href} to={item.href}
            className={({ isActive }) => clsx("relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", isActive ? "text-primary" : "text-body")}>
            <item.icon className="h-5 w-5" />{item.label}
          </NavLink>
        ))}
        <Button variant="ghost" onClick={() => setMoreOpen(true)} className="relative min-h-14 flex-1 flex-col gap-0.5 rounded-none px-1 text-[11px]" aria-haspopup="dialog">
          <MoreHorizontal className="h-5 w-5" />More
          {unread > 0 && overflowItems.some((i) => i.label === "Inbox") && <span className="absolute right-[28%] top-2 h-2 w-2 rounded-full bg-danger" aria-hidden />}
        </Button>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-30 flex items-end bg-ink/40 lg:hidden" onMouseDown={() => setMoreOpen(false)} role="presentation">
          <div role="dialog" aria-modal="true" aria-label="More" onMouseDown={(e) => e.stopPropagation()} className="w-full rounded-t-2xl bg-surface p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            <div className="mb-1 flex items-center justify-between px-2"><span className="text-[13px] font-semibold">More</span>
              <Button variant="ghost" onClick={() => setMoreOpen(false)} aria-label="Close" className="p-2"><X className="h-4 w-4" /></Button></div>
            {[...overflowItems.map((i) => ({ label: i.label, href: i.href, Icon: i.icon })), ...quickActions.map((a) => ({ ...a, Icon: null }))].map((i) => (
              <Link key={i.href} to={i.href} className="flex min-h-12 items-center gap-3 rounded-control px-3 text-[14px] hover:bg-canvas">
                {i.Icon && <i.Icon className="h-5 w-5 text-body" />}{i.label}
              </Link>
            ))}
            <Button variant="ghost" onClick={handleSignOut} className="min-h-12 w-full justify-start text-danger hover:bg-danger-subtle"><LogOut className="h-5 w-5" />Sign out</Button>
          </div>
        </div>
      )}

      <CommandPalette open={palette} onClose={() => setPalette(false)} items={navItems} extra={isAdmin ? [...quickActions, { label: "Admin console", href: "/admin" }] : quickActions} />
      <ToastHost />
    </div>
  );
}
