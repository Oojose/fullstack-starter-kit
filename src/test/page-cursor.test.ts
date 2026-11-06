import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { afterCursorFilter, isCursor, splitPage, PAGE_SIZE } from "../lib/pageCursor";

const ID = "123e4567-e89b-12d3-a456-426614174000";
const row = (n: number) => ({ id: `123e4567-e89b-12d3-a456-4266141740${String(n).padStart(2, "0")}`, createdAt: `2026-11-05T10:00:${String(60 - n).padStart(2, "0")}+00:00` });

describe("afterCursorFilter", () => {
  it("builds the keyset condition", () => expect(afterCursorFilter({ createdAt: "2026-11-05T10:00:00+00:00", id: ID })).toBe(`created_at.lt.2026-11-05T10:00:00+00:00,and(created_at.eq.2026-11-05T10:00:00+00:00,id.lt.${ID})`));
  it("refuses anything that is not a timestamp and an id, so nothing can be spliced into the filter", () => {
    expect(() => afterCursorFilter({ createdAt: "x),or(status.eq.PAID", id: ID })).toThrow();
    expect(() => afterCursorFilter({ createdAt: "2026-11-05T10:00:00Z", id: "1) or (1=1" })).toThrow();
  });
  it("recognises valid and invalid cursors", () => {
    expect(isCursor({ createdAt: "2026-11-05T10:00:00.123456+00:00", id: ID })).toBe(true);
    expect(isCursor(null)).toBe(false); expect(isCursor({})).toBe(false);
  });
});

describe("splitPage", () => {
  it("returns everything and no next page when the list is short", () => expect(splitPage([row(1), row(2)], 5)).toEqual({ rows: [row(1), row(2)], next: null }));
  it("an exact fit is the last page", () => expect(splitPage([row(1), row(2)], 2).next).toBeNull());
  it("one extra row means there is a next page, starting after the last row shown", () => {
    const r = splitPage([row(1), row(2), row(3)], 2);
    expect(r.rows).toHaveLength(2);
    expect(r.next).toEqual({ createdAt: row(2).createdAt, id: row(2).id });
  });
  it("default page size", () => expect(PAGE_SIZE).toBe(50));
});

describe("orders list wiring", () => {
  const page = readFileSync("src/features/orders/pages.tsx", "utf8");
  it("pages from the server and fetches the rest while a search or filter is active", () => {
    expect(page).toContain("ordersRepository.listPage(pageParam)");
    expect(page).toMatch(/if \(filtering && more\) fetchNextPage\(\)/);
  });
  it("the repository asks for one extra row and orders by a unique key", () => {
    const repo = readFileSync("src/lib/repositories/orders.ts", "utf8");
    expect(repo).toContain(".limit(size + 1)");
    expect(repo).toContain('.order("id", { ascending: false })');
  });
});
