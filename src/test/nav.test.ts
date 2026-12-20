import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";
import { NAV_BY_ROLE, groupedNav, mobileTabs, createActions, type NavItem } from "../app/nav";

const routesSrc = readFixture("../app/routes.tsx");
const BASE: Record<string, string> = { buyer: "buyer", seller: "seller", agent: "transporter", sourcer: "sourcer" };

/** The path="…" values declared inside one role's route block, plus the shared trust routes. */
function pathsFor(base: string): string[] {
  const start = routesSrc.indexOf(`<Route path="/${base}" element={<AppShell />}>`);
  const block = routesSrc.slice(start, routesSrc.indexOf("</Route>", start));
  const own = [...block.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]!);
  const trustStart = routesSrc.indexOf("const trustRoutes");
  const trust = [...routesSrc.slice(trustStart, routesSrc.indexOf("</>", trustStart)).matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]!);
  return [...own, ...trust];
}
const seg = (href: string) => href.split("/")[2]!;
const routeFor = (paths: string[], s: string) => paths.some((p) => p === s || p.startsWith(`${s}/`) || p.split("/")[0] === s);

describe("navigation", () => {
  for (const [role, base] of Object.entries(BASE)) {
    const items: NavItem[] = NAV_BY_ROLE[role as keyof typeof NAV_BY_ROLE];
    it(`${role}: no duplicate destinations or labels, all under /${base}`, () => {
      expect(new Set(items.map((i) => i.href)).size).toBe(items.length);
      expect(new Set(items.map((i) => i.label)).size).toBe(items.length);
      for (const i of items) expect(i.href.startsWith(`/${base}/`)).toBe(true);
    });
    it(`${role}: every menu item has a real route`, () => {
      const paths = pathsFor(base);
      for (const i of items) expect(routeFor(paths, seg(i.href))).toBe(true);
      expect(items.some((i) => i.label === "Inbox")).toBe(true);
      expect(items.some((i) => i.label === "Settings")).toBe(true);
    });
    it(`${role}: groups come out in a fixed order with nothing lost`, () => {
      const g = groupedNav(items);
      expect(g.flatMap((x) => x.items).length).toBe(items.length);
      expect(g[0]!.group).toBe("work");
    });
  }
  it("retired menu entries redirect instead of 404", () => {
    for (const to of ['"/buyer/payments"', '"/seller/payments"', '"/transporter/payments"', '"/sourcer/payments"', '"/seller/orders?tab=requests"', '"/seller/orders?tab=shipping"', '"/transporter/deals"', '"/transporter/settings/notifications"']) expect(routesSrc).toContain(`<Navigate to=${to}`);
  });
  it("the retired entries are gone from every menu", () => {
    const labels = Object.values(NAV_BY_ROLE).flat().map((i) => i.label);
    for (const gone of ["Wallet", "Financing", "Shipments", "Requests", "Buyers", "Notifications"]) {
      // "Requests" survives only as the sourcer's home list
      if (gone === "Requests") expect(NAV_BY_ROLE.seller.some((i) => i.label === gone)).toBe(false);
      else expect(labels).not.toContain(gone);
    }
    for (const role of Object.keys(NAV_BY_ROLE) as Array<keyof typeof NAV_BY_ROLE>) {
      expect(NAV_BY_ROLE[role].some((item) => item.label === "Payments")).toBe(true);
    }
  });

  for (const [role, base] of Object.entries(BASE)) {
    const r = role as keyof typeof NAV_BY_ROLE;
    it(`${role}: the phone bar has at most five tabs, core actions only, Create in the middle, Profile last`, () => {
      const t = mobileTabs(r);
      const all = [...t.left, ...t.right];
      expect(all.length + (t.create ? 1 : 0)).toBeLessThanOrEqual(5);
      expect(t.right.map((i) => i.label)).toEqual(["Inbox", "Profile"]);
      expect(t.right[1]!.href).toBe(`/${base}/me`);
      expect(routeFor(pathsFor(base), "me")).toBe(true);
      for (const i of t.left) expect(NAV_BY_ROLE[r].some((n) => n.href === i.href)).toBe(true);
      for (const hidden of ["Wallet", "Analytics", "Settings", "Help"]) expect(all.some((i) => i.label === hidden)).toBe(false);   // those live in Profile
    });
    it(`${role}: Create offers real screens, with proposing a deal first`, () => {
      const a = createActions(r);
      expect(mobileTabs(r).create).toBe(a.length > 0);
      for (const x of a) expect(routeFor(pathsFor(base), seg(x.href))).toBe(true);
      if (a.length) expect(a[0]!.href).toBe(`/${base}/deals/new`);
    });
  }
  it("Home is the far-left tab for everyone who has a Home", () => {
    for (const r of ["buyer", "seller", "agent"] as const) expect(mobileTabs(r).left[0]!.label).toBe("Home");
  });
  it("a Sourcer, who answers requests rather than raising them, gets no Create button", () => expect(mobileTabs("sourcer").create).toBe(false));
});
