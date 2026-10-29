import type { ComponentType } from "react";
import {
  LifeBuoy, Scale, BadgeCheck, Home, ShoppingCart, Store, Wallet, Landmark, BarChart3, Inbox, Settings,
  PackageSearch, Truck, Handshake, Users, Bell, Package, ShoppingBasket, UserCog,
} from "lucide-react";
import type { Role } from "@/types/domain";

export interface NavItem {
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  mobilePrimary?: boolean;
}

/** Each role gets its own interface and its own primary actions — not one generic shell. */
export const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  buyer: [
    { label: "Home", href: "/buyer/home", icon: Home, mobilePrimary: true },
    { label: "Orders", href: "/buyer/orders", icon: ShoppingCart, mobilePrimary: true },
    { label: "Sellers", href: "/buyer/sellers", icon: Store, mobilePrimary: true },
    { label: "Payments", href: "/buyer/payments", icon: Wallet, mobilePrimary: true },
    { label: "Financing", href: "/buyer/financing", icon: Landmark },
    { label: "Analytics", href: "/buyer/analytics", icon: BarChart3 },
    { label: "Sourcing", href: "/buyer/sourcing", icon: ShoppingBasket },
    { label: "Wallet", href: "/buyer/wallet", icon: Landmark },
    { label: "Inbox", href: "/buyer/inbox", icon: Inbox, mobilePrimary: true },
    { label: "Disputes", href: "/buyer/disputes", icon: Scale },
    { label: "Verification", href: "/buyer/verification", icon: BadgeCheck },
    { label: "Help", href: "/buyer/support", icon: LifeBuoy },
    { label: "Settings", href: "/buyer/settings", icon: Settings },
  ],
  seller: [
    { label: "Home", href: "/seller/home", icon: Home, mobilePrimary: true },
    { label: "Requests", href: "/seller/requests", icon: PackageSearch, mobilePrimary: true },
    { label: "Orders", href: "/seller/orders", icon: ShoppingCart, mobilePrimary: true },
    { label: "Shipments", href: "/seller/shipments", icon: Truck, mobilePrimary: true },
    { label: "Payments", href: "/seller/payments", icon: Wallet },
    { label: "Sourcing", href: "/seller/sourcing", icon: ShoppingBasket },
    { label: "Analytics", href: "/seller/analytics", icon: BarChart3 },
    { label: "Wallet", href: "/seller/wallet", icon: Landmark },
    { label: "Inbox", href: "/seller/inbox", icon: Inbox, mobilePrimary: true },
    { label: "Disputes", href: "/seller/disputes", icon: Scale },
    { label: "Verification", href: "/seller/verification", icon: BadgeCheck },
    { label: "Help", href: "/seller/support", icon: LifeBuoy },
    { label: "Settings", href: "/seller/settings", icon: Settings },
  ],
  agent: [
    { label: "Home", href: "/transporter/home", icon: Home, mobilePrimary: true },
    { label: "Deals", href: "/transporter/deals", icon: Handshake, mobilePrimary: true },
    { label: "Deliveries", href: "/transporter/deliveries", icon: Package, mobilePrimary: true },
    { label: "Buyers", href: "/transporter/buyers", icon: Users },
    { label: "Sellers", href: "/transporter/sellers", icon: Store, mobilePrimary: true },
    { label: "Sourcing", href: "/transporter/sourcing", icon: ShoppingBasket },
    { label: "Analytics", href: "/transporter/analytics", icon: BarChart3 },
    { label: "Wallet", href: "/transporter/wallet", icon: Landmark },
    { label: "Notifications", href: "/transporter/notifications", icon: Bell },
    { label: "Inbox", href: "/transporter/inbox", icon: Inbox, mobilePrimary: true },
    { label: "Disputes", href: "/transporter/disputes", icon: Scale },
    { label: "Verification", href: "/transporter/verification", icon: BadgeCheck },
    { label: "Help", href: "/transporter/support", icon: LifeBuoy },
    { label: "Settings", href: "/transporter/settings", icon: Settings },
  ],
  sourcer: [
    { label: "Requests", href: "/sourcer/sourcing", icon: ShoppingBasket, mobilePrimary: true },
    { label: "Profile", href: "/sourcer/profile", icon: UserCog, mobilePrimary: true },
    { label: "Wallet", href: "/sourcer/wallet", icon: Landmark, mobilePrimary: true },
    { label: "Analytics", href: "/sourcer/analytics", icon: BarChart3 },
    { label: "Inbox", href: "/sourcer/inbox", icon: Inbox, mobilePrimary: true },
    { label: "Disputes", href: "/sourcer/disputes", icon: Scale },
    { label: "Verification", href: "/sourcer/verification", icon: BadgeCheck },
    { label: "Help", href: "/sourcer/support", icon: LifeBuoy },
  ],
};

/** What people see. The stored role identifier stays "agent" (database enum, historical records); on screen it is always "Transporter". */
export const ROLE_LABEL: Record<Role, string> = { buyer: "Buyer", seller: "Seller", agent: "Transporter", sourcer: "Sourcer" };

/** The first URL segment for a role: /buyer, /seller, /transporter, /sourcer. */
export function routeBase(role: Role | string | null): string { return role === "agent" ? "transporter" : String(role); }
/** Inverse of routeBase, for reading the role out of a URL segment (the old /agent prefix is still understood). */
export function roleFromSegment(segment: string | undefined): Role | null {
  if (segment === "transporter" || segment === "agent") return "agent";
  return segment === "buyer" || segment === "seller" || segment === "sourcer" ? segment : null;
}
