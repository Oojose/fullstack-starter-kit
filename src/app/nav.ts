import type { ComponentType } from "react";
import {
  LifeBuoy, Scale, BadgeCheck, Home, ShoppingCart, Store, CreditCard, BarChart3, Inbox, Settings,
  Handshake, Package, ShoppingBasket, UserCog, Radio, Truck, UserRound,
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
 *  Wallet + Financing -> Payments (provider transactions and receipts); seller Requests + Orders + Shipments -> Orders (tabs);
 *  transporter Buyers (same screen as Deals) and Notifications (same screen as Settings > Notifications) removed;
 *  Financing removed (it was an empty "not available yet" page). Old URLs redirect (see routes.tsx).
 */
export const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  buyer: [
    { label: "Home", href: "/buyer/home", icon: Home, group: "work" },
    { label: "Orders", href: "/buyer/orders", icon: ShoppingCart, group: "work" },
    { label: "Find a seller", href: "/buyer/sellers", icon: Store, group: "work" },
    { label: "Sourcing", href: "/buyer/sourcing", icon: ShoppingBasket, group: "work" },
    { label: "Payments", href: "/buyer/payments", icon: CreditCard, group: "money" },
    { label: "Analytics", href: "/buyer/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/buyer/inbox", icon: Inbox, group: "talk" },
    ...trust("buyer"), ...tail("buyer"),
  ],
  seller: [
    { label: "Home", href: "/seller/home", icon: Home, group: "work" },
    { label: "Orders", href: "/seller/orders", icon: ShoppingCart, group: "work" },
    { label: "Sourcing", href: "/seller/sourcing", icon: ShoppingBasket, group: "work" },
    { label: "Transporters", href: "/seller/transporters", icon: Truck, group: "work" },
    { label: "Payments", href: "/seller/payments", icon: CreditCard, group: "money" },
    { label: "Analytics", href: "/seller/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/seller/inbox", icon: Inbox, group: "talk" },
    ...trust("seller"), ...tail("seller"),
  ],
  agent: [
    { label: "Home", href: "/transporter/home", icon: Home, group: "work" },
    { label: "Deliveries", href: "/transporter/deliveries", icon: Package, group: "work" },
    { label: "Deals", href: "/transporter/deals", icon: Handshake, group: "work" },
    { label: "Find a seller", href: "/transporter/sellers", icon: Store, group: "work" },
    { label: "Sourcing", href: "/transporter/sourcing", icon: ShoppingBasket, group: "work" },
    { label: "Payments", href: "/transporter/payments", icon: CreditCard, group: "money" },
    { label: "Analytics", href: "/transporter/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/transporter/inbox", icon: Inbox, group: "talk" },
    ...trust("transporter"), ...tail("transporter"),
  ],
  sourcer: [
    { label: "Requests", href: "/sourcer/sourcing", icon: ShoppingBasket, group: "work" },
    { label: "Nearby requests", href: "/sourcer/nearby", icon: Radio, group: "work" },
    { label: "Transporters", href: "/sourcer/transporters", icon: Truck, group: "work" },
    { label: "Profile", href: "/sourcer/profile", icon: UserCog, group: "work" },
    { label: "Payments", href: "/sourcer/payments", icon: CreditCard, group: "money" },
    { label: "Analytics", href: "/sourcer/analytics", icon: BarChart3, group: "money" },
    { label: "Inbox", href: "/sourcer/inbox", icon: Inbox, group: "talk" },
    ...trust("sourcer"), ...tail("sourcer"),
  ],
};

/**
 * The phone's bottom bar: at most five tabs, only the app's core actions. Home (or the role's main list) on the left, the Create button in the middle (the way TikTok and
 * YouTube do it), Inbox and Profile on the right. Everything else (wallet, analytics, settings, help) lives in Profile; settings are also in the top-right account menu.
 * A Sourcer has no create button (Sourcers answer requests; they don't raise them), so that bar has four tabs.
 */
export interface MobileTabs { left: NavItem[]; right: NavItem[]; create: boolean }
const LEFT_TABS: Record<Role, [string, string]> = { buyer: ["Home", "Orders"], seller: ["Home", "Orders"], agent: ["Home", "Deliveries"], sourcer: ["Requests", "Nearby requests"] };
export function mobileTabs(role: Role): MobileTabs {
  const items = NAV_BY_ROLE[role], b = routeBase(role);
  const pick = (label: string) => items.find((i) => i.label === label)!;
  return {
    left: LEFT_TABS[role].map(pick),
    right: [pick("Inbox"), { label: "Profile", href: `/${b}/me`, icon: UserRound, group: "account" }],
    create: createActions(role).length > 0,
  };
}

/** What the middle button offers. Proposing a deal comes first: connecting people and making deals is what TES is for. */
export interface CreateAction { label: string; hint: string; href: string }
export function createActions(role: Role): CreateAction[] {
  const b = routeBase(role);
  const deal: CreateAction = { label: "Propose a deal", hint: "Agree terms with someone you know, found by phone or username", href: `/${b}/deals/new` };
  const sourcer: CreateAction = { label: "Request a Sourcer", hint: "Ask a Sourcer to find and buy something for you", href: `/${b}/sourcing/new` };
  if (role === "buyer") return [deal, { label: "Request what you need", hint: "Sellers and Sourcers nearby see it; the first to accept gets the order", href: "/buyer/orders/new" }, { label: "Order from a seller", hint: "Find a seller and order directly", href: "/buyer/sellers" }, sourcer];
  if (role === "seller" || role === "agent") return [deal, sourcer];
  return [];
}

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
