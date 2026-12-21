import { clsx } from "clsx";
import { Plus } from "lucide-react";
import { NavLink, useLocation } from "@/lib/router-compat";
import type { MobileTabs, NavItem } from "@/app/nav";

/**
 * The phone's bottom bar (see mobileTabs in nav.ts). Tapping the tab you are already on takes you back to the top of that tab: from a nested screen to the tab's first
 * screen, and from the first screen to the top of its list.
 */
export function MobileTabBar({ tabs, unread, onCreate }: { tabs: MobileTabs; unread: number; onCreate: () => void }) {
  const { pathname } = useLocation();
  const tab = (item: NavItem) => (
    <NavLink key={item.href} to={item.href}
      onClick={(e) => { if (pathname === item.href) { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); } }}
      className={({ isActive }) => clsx("relative flex min-h-[62px] flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-semibold tracking-[0.01em]", isActive ? "text-primary" : "text-body")}>
      <item.icon className="h-[19px] w-[19px]" aria-hidden />{item.label}
      {item.label === "Inbox" && unread > 0 && <span className="absolute right-[28%] top-2 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-primary-foreground" aria-label={`${unread} unread`}>{unread > 9 ? "9+" : unread}</span>}
    </NavLink>
  );
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-30 flex items-stretch border-t border-border/70 bg-surface/95 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-8px_28px_rgb(0_0_0_/_0.045)] backdrop-blur-2xl lg:hidden">
      {tabs.left.map(tab)}
      {tabs.create && (
        <div className="flex flex-1 items-center justify-center">
          <button onClick={onCreate} aria-haspopup="dialog" aria-label="Create"
            className="-mt-4 flex h-[50px] w-[50px] items-center justify-center rounded-[18px] bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors duration-local hover:bg-primary-hover active:scale-95">
            <Plus className="h-6 w-6" aria-hidden />
          </button>
        </div>
      )}
      {tabs.right.map(tab)}
    </nav>
  );
}
