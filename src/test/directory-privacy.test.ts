import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const sql = read("../../supabase/migrations/20261104100000_close_seller_directory.sql");
const usernames = read("../../supabase/migrations/20261103100000_usernames_and_find_party.sql");

describe("nobody can browse sellers", () => {
  it("the open 'any signed-in user' read policy is replaced by one limited to people in a deal", () => {
    expect(sql).toContain("drop policy if exists seller_profiles_select_all on seller_profiles");
    expect(sql).toMatch(/create policy seller_profiles_select_related on seller_profiles for select to authenticated using \(/);
    for (const part of ["user_id = (select auth.uid())", "caller_is_platform_admin()", "o.buyer_id, o.agent_id, o.deal_agent_id", "dm.agent_id = (select auth.uid())"]) expect(sql).toContain(part);
  });
  it("a single storefront card is rate-limited, takes one id, and never includes coordinates", () => {
    const card = sql.slice(sql.indexOf("function public.seller_card"), sql.indexOf("revoke all on function public.seller_card"));
    expect(card).toContain("rate_limit_hit");
    expect(card).not.toMatch(/pickup_latitude|pickup_longitude/);
  });
  it("the popup lists only people you have settled an order with", () => {
    expect(sql).toContain("drop function if exists broadcast_candidates");
    expect(sql).toMatch(/o\.buyer_id = auth\.uid\(\) and o\.status in \('SETTLED', 'CLOSED'\)/);
  });
  it("the client no longer reads seller rows directly or calls the removed functions", () => {
    const repo = read("../lib/repositories/sellers.ts");
    expect(repo).not.toMatch(/from\("seller_profiles"\)\.select\(SELLER/);
    expect(repo).toContain('rpc("seller_card"');
    expect(read("../lib/repositories/broadcasts.ts")).not.toContain("broadcast_candidates");
  });
});

describe("usernames cannot be enumerated before sign-in", () => {
  it("there is no public 'is this name free' function", () => {
    expect(usernames).not.toMatch(/create or replace function public\.username_available/);
    expect(read("../app/auth/SignUpPage.tsx")).not.toContain("username_available");
    expect(read("../integrations/supabase/types.ts")).not.toContain("username_available");
  });
});
