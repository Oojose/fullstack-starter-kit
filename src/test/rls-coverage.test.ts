import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

/** Every table the migrations create must have row-level security switched on, so a new table can never ship readable by everyone. */
const dir = "supabase/migrations";
const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");

const created = new Set([...sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)/gi)].map((m) => m[1]!));
const dropped = new Set([...sql.matchAll(/drop table (?:if exists )?(?:public\.)?(\w+)/gi)].map((m) => m[1]!));
const secured = new Set([...sql.matchAll(/alter table (?:public\.)?(\w+) enable row level security/gi)].map((m) => m[1]!));
// Tables enabled inside a loop over names, e.g. foreach t in array array['a','b'] ... execute format('alter table %I enable row level security', t)
for (const block of sql.matchAll(/array\[([^\]]+)\][\s\S]{0,400}?enable row level security/gi)) for (const n of block[1]!.matchAll(/'(\w+)'/g)) secured.add(n[1]!);

describe("row-level security coverage", () => {
  it("creates tables", () => expect(created.size).toBeGreaterThan(40));
  it("has RLS on every table", () => {
    const missing = [...created].filter((t) => !dropped.has(t) && !secured.has(t)).sort();
    expect(missing).toEqual([]);
  });
  it("never disables RLS", () => expect(sql).not.toMatch(/disable row level security/i));
});
