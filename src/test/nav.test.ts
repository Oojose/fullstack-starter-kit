import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { NAV_BY_ROLE, groupedNav, type NavItem } from "../app/nav";

const routesSrc = readFileSync(new URL("../app/routes.tsx", import.meta.url), "utf8");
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
    it(`${role}: every menu item has a real route, and a phone gets at most 4 primary tabs`, () => {
      const paths = pathsFor(base);
      for (const i of items) expect(routeFor(paths, seg(i.href))).toBe(true);
      expect(items.filter((i) => i.mobilePrimary).length).toBeLessThanOrEqual(4);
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
    for (const to of ['"/buyer/wallet?tab=payments"', '"/seller/orders?tab=requests"', '"/seller/orders?tab=shipping"', '"/transporter/deals"', '"/transporter/settings/notifications"']) expect(routesSrc).toContain(`<Navigate to=${to}`);
  });
  it("the retired entries are gone from every menu", () => {
    const labels = Object.values(NAV_BY_ROLE).flat().map((i) => i.label);
    for (const gone of ["Payments", "Financing", "Shipments", "Requests", "Buyers", "Notifications"]) {
      // "Requests" survives only as the sourcer's home list
      if (gone === "Requests") expect(NAV_BY_ROLE.seller.some((i) => i.label === gone)).toBe(false);
      else expect(labels).not.toContain(gone);
    }
  });
});
