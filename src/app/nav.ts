import type { ComponentType } from "react";
import {
  LifeBuoy, Scale, BadgeCheck, Home, ShoppingCart, Store, Wallet, BarChart3, Inbox, Settings,
  Handshake, Package, ShoppingBasket, UserCog, Radio,
} from "lucide-react";
import type { Role } from "@/types/domain";

export type NavGroup = "work" | "money" | "talk" | "trust" | "account";
export const NAV_GROUP_LABEL: Record<NavGroup, string> = { work: "Work", money: "Money", talk: "Messages", trust: "Trust & safety", account: "Account" };
export const NAV_GROUP_ORDER: NavGroup[] = ["work", "money", "talk", "trust", "account"];

export interface NavItem {
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  group: NavGroup;
  mobilePrimary?: boolean;
}

const trust = (b: string): NavItem[] => [
  { label: "Disputes", href: `/${b}/disputes`, icon: Scale, group: "trust" },
  { label: "Verification", href: `/${b}/verification`, icon: BadgeCheck, group: "trust" },
];
const tail = (b: string): NavItem[] => [
  { label: "Help", href: `/${b}/support`, icon: LifeBuoy, group: "account" },
  { label: "Settings", href: `/${b}/settings`, icon: Settings, group: "account" },
];

/**
 * Each role gets its own interface and primary actions. Redesign (30 Oct): one entry per job, no duplicates —
 *  Payments + Wallet + Financing -> Wallet (tabs); seller Requests + Orders + Shipments -> Orders (tabs);
 *  transporter Buyers (same screen as Deals) and Notifications (same screen as Settings > Notifications) removed;
 *  Financing removed (it was an empty "not available yet" page). Old URLs redirect (see routes.tsx).
 */
export const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  buyer: [
    { label: "Home", href: "/buyer/home", icon: Home, group: "work", mobilePrimary: true },
    { label: "Orders", href: "/buyer/orders", icon: ShoppingCart, group: "work", mobilePrimary: true },
    { label: "Sellers", href: "/buyer/sellers", icon: Store, group: "work" },
    { label: "Sourcing", href: "/buyer/sourcing", icon: ShoppingBasket, group: "work" },
    { label: "Wallet", href: "/buyer/wallet", icon: Wallet, group: "money", mobilePrimary: true },
    { label: "Analytics", href: "/buyer/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/buyer/inbox", icon: Inbox, group: "talk", mobilePrimary: true },
    ...trust("buyer"), ...tail("buyer"),
  ],
  seller: [
    { label: "Home", href: "/seller/home", icon: Home, group: "work", mobilePrimary: true },
    { label: "Orders", href: "/seller/orders", icon: ShoppingCart, group: "work", mobilePrimary: true },
    { label: "Sourcing", href: "/seller/sourcing", icon: ShoppingBasket, group: "work" },
    { label: "Wallet", href: "/seller/wallet", icon: Wallet, group: "money", mobilePrimary: true },
    { label: "Analytics", href: "/seller/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/seller/inbox", icon: Inbox, group: "talk", mobilePrimary: true },
    ...trust("seller"), ...tail("seller"),
  ],
  agent: [
    { label: "Home", href: "/transporter/home", icon: Home, group: "work", mobilePrimary: true },
    { label: "Deliveries", href: "/transporter/deliveries", icon: Package, group: "work", mobilePrimary: true },
    { label: "Deals", href: "/transporter/deals", icon: Handshake, group: "work" },
    { label: "Sellers", href: "/transporter/sellers", icon: Store, group: "work" },
    { label: "Sourcing", href: "/transporter/sourcing", icon: ShoppingBasket, group: "work" },
    { label: "Wallet", href: "/transporter/wallet", icon: Wallet, group: "money", mobilePrimary: true },
    { label: "Analytics", href: "/transporter/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/transporter/inbox", icon: Inbox, group: "talk", mobilePrimary: true },
    ...trust("transporter"), ...tail("transporter"),
  ],
  sourcer: [
    { label: "Requests", href: "/sourcer/sourcing", icon: ShoppingBasket, group: "work", mobilePrimary: true },
    { label: "Nearby requests", href: "/sourcer/nearby", icon: Radio, group: "work" },
    { label: "Profile", href: "/sourcer/profile", icon: UserCog, group: "work", mobilePrimary: true },
    { label: "Wallet", href: "/sourcer/wallet", icon: Wallet, group: "money", mobilePrimary: true },
    { label: "Analytics", href: "/sourcer/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/sourcer/inbox", icon: Inbox, group: "talk", mobilePrimary: true },
    ...trust("sourcer"), ...tail("sourcer"),
  ],
};

/** Group a role's items in display order, skipping empty groups. */
export function groupedNav(items: NavItem[]): { group: NavGroup; label: string; items: NavItem[] }[] {
  return NAV_GROUP_ORDER.map((g) => ({ group: g, label: NAV_GROUP_LABEL[g], items: items.filter((i) => i.group === g) })).filter((g) => g.items.length > 0);
}

/** What people see. The stored role identifier stays "agent" (database enum, historical records); on screen it is always "Transporter". */
export const ROLE_LABEL: Record<Role, string> = { buyer: "Buyer", seller: "Seller", agent: "Transporter", sourcer: "Sourcer" };

/** The first URL segment for a role: /buyer, /seller, /transporter, /sourcer. */
export function routeBase(role: Role | string): string { return role === "agent" ? "transporter" : String(role); }
/** Inverse of routeBase, for reading the role out of a URL segment (the old /agent prefix is still understood). */
export function roleFromSegment(segment: string | undefined): Role | null {
  if (segment === "transporter" || segment === "agent") return "agent";
  return segment === "buyer" || segment === "seller" || segment === "sourcer" ? segment : null;
}
