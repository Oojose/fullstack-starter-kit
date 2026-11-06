import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { secondsLeft, countdownLabel, isTaken, friendlyClaimError, priceProblem, composerProblems, sentMessage } from "../features/broadcast/helpers";
import { notificationTarget } from "../features/inbox/target";

describe("broadcast helpers", () => {
  it("counts down and labels the time left", () => {
    const now = Date.parse("2026-10-30T10:00:00Z");
    expect(secondsLeft("2026-10-30T10:12:00Z", now)).toBe(720);
    expect(secondsLeft("2026-10-30T09:00:00Z", now)).toBe(0);
    expect(secondsLeft("nonsense", now)).toBe(0);
    expect(countdownLabel(0)).toBe("Closed");
    expect(countdownLabel(42)).toBe("42 s");
    expect(countdownLabel(720)).toBe("12 min");
    expect(countdownLabel(7500)).toBe("2 h 05 min");
  });
  it("turns the database's TAKEN error into a kind message", () => {
    expect(isTaken("TAKEN: someone else responded first, or the request has closed.")).toBe(true);
    expect(isTaken("Your price must be above 0")).toBe(false);
    expect(friendlyClaimError("TAKEN: x")).toContain("Someone else responded first");
    expect(friendlyClaimError("This request wasn't sent to you.")).toBe("This request wasn't sent to you.");
  });
  it("a seller can never price above the buyer's limit", () => {
    expect(priceProblem(9500, 9500)).toBe(null);
    expect(priceProblem(9000, 9500)).toBe(null);
    expect(priceProblem(9501, 9500)).not.toBe(null);
    expect(priceProblem(0, 9500)).not.toBe(null);
    expect(priceProblem(NaN, 9500)).not.toBe(null);
  });
  it("the composer asks for the five things a seller needs to say yes at once", () => {
    expect(Object.keys(composerProblems({ item: "", category: "", quantity: 0, maxUnitPrice: 0, city: "" })).sort()).toEqual(["category", "city", "item", "maxUnitPrice", "quantity"]);
    expect(composerProblems({ item: "20 bags of cement", category: "building", quantity: 20, maxUnitPrice: 9500, city: "Benin City" })).toEqual({});
  });
  it("says plainly when nobody is registered nearby", () => {
    expect(sentMessage(0).ok).toBe(false);
    expect(sentMessage(1).text).toContain("1 person");
    expect(sentMessage(7).text).toContain("7 people");
  });
  it("broadcast notifications open the right screen for each role", () => {
    const n = { eventType: "broadcast_new", title: "New request nearby: cement", relatedOrderId: null, relatedDealId: null };
    expect(notificationTarget(n, "seller")).toBe("/seller/orders?tab=nearby");
    expect(notificationTarget(n, "sourcer")).toBe("/sourcer/nearby");
    expect(notificationTarget({ ...n, eventType: "broadcast_expired", title: "No one took your request" }, "buyer")).toBe("/buyer/orders?tab=requests");
    expect(notificationTarget({ ...n, eventType: "broadcast_claimed", relatedOrderId: "o1" }, "buyer")).toBe("/buyer/orders/o1");
  });
});

// The SQL could not be executed where this was written, so these pin the properties that matter by reading the migration.
describe("roles and broadcasts migration (static checks)", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261030110000_roles_and_broadcasts.sql", import.meta.url), "utf8");
  const fn = (name: string) => { const i = sql.indexOf(`function ${name}(`); return sql.slice(i, sql.indexOf("end $$;", i)); };
  it("claiming is one conditional UPDATE, so only one caller can win", () => {
    const c = fn("claim_broadcast");
    expect(c).toMatch(/update order_broadcasts set status = 'claimed'[\s\S]*where id = p_id and status = 'open' and expires_at > now\(\) returning/);
    expect(c).toContain("TAKEN");
    expect(c).toMatch(/v_price > v_b\.max_unit_price/);             // never above the buyer's limit
    expect(c).toMatch(/from broadcast_recipients where broadcast_id = p_id and user_id = v_uid and role = v_role/);   // only people it was sent to
  });
  it("sellers and sourcers never receive buyer coordinates or identity from the feed", () => {
    const f = fn("my_broadcast_feed");
    expect(f).not.toMatch(/delivery_latitude|delivery_longitude|buyer_id/);
    expect(sql).toMatch(/create policy order_broadcasts_select_buyer on order_broadcasts for select using \(buyer_id = auth\.uid\(\)\)/);
  });
  it("nobody can write the broadcast tables or role list directly", () => {
    expect(sql).toMatch(/revoke insert, update, delete on order_broadcasts, broadcast_recipients from authenticated, anon/);
    expect(sql).toMatch(/revoke insert, update, delete on profile_roles from authenticated, anon/);
  });
  it("you can only switch to a role you hold, and admin/verification stay locked", () => {
    const g = fn("profiles_guard");
    expect(g).toMatch(/not exists \(select 1 from profile_roles where user_id = old\.id and role = new\.role\)/);
    expect(g).toMatch(/is_platform_admin is distinct from old\.is_platform_admin/);
    expect(fn("switch_my_role")).toMatch(/profile_roles where user_id = v_uid/);
  });
  it("every function is granted to signed-in users only, never anon", () => {
    expect(sql).toMatch(/revoke all on function public\.%s from public, anon/);
    expect(sql).not.toMatch(/grant execute[^;]*\banon\b/);
  });
  it("creating a request needs the buyer role, a limit price and a bounded number of open requests", () => {
    const c = fn("create_broadcast");
    expect(c).toMatch(/role = 'buyer'/);
    expect(c).toMatch(/most you will pay per unit/);
    expect(c).toMatch(/v_cnt >= 10/);
    expect(c).toMatch(/limit 100/);
  });
});

describe("fixes found in review", () => {
  const fix = readFileSync(new URL("../../supabase/migrations/20261030130000_item2_fixes_notification_defaults.sql", import.meta.url), "utf8");
  const first = readFileSync(new URL("../../supabase/migrations/20261030110000_roles_and_broadcasts.sql", import.meta.url), "utf8");
  // The newest definition of the defaults (it replaced the one in `fix` when push alerts were added).
  const latest = readFileSync(new URL("../../supabase/migrations/20261104110100_push_sms_email_delivery.sql", import.meta.url), "utf8");
  it("the profile guard only applies to direct writes by signed-in users, so server functions can still record verification decisions", () => {
    for (const sql of [fix, first]) expect(sql).toMatch(/auth\.uid\(\) is not null and current_user in \('authenticated', 'anon'\) and not caller_is_platform_admin\(\)/);
  });
  it("broadcast alerts reach WhatsApp and Telegram by default, in the database and on the settings screen alike", () => {
    expect(latest).toMatch(/when 'broadcast_new' then array\['whatsapp', 'telegram', 'push'\]/);
    const prefs = readFileSync(new URL("../lib/notification-prefs.ts", import.meta.url), "utf8");
    expect(prefs).toMatch(/broadcast_new: \["in_app", "push", "whatsapp", "telegram"\]/);
    expect(readFileSync(new URL("../types/domain.ts", import.meta.url), "utf8")).toContain('"broadcast_new"');
  });
  it("the database defaults match the screen's defaults for every event type", () => {
    const prefs = readFileSync(new URL("../lib/notification-prefs.ts", import.meta.url), "utf8");
    const screen: Record<string, string[]> = {};
    for (const m of prefs.matchAll(/^\s+(\w+): \[([^\]]*)\]/gm)) screen[m[1]!] = m[2]!.split(",").map((x) => x.trim().replace(/"/g, "")).filter((c) => c && c !== "in_app");
    const db: Record<string, string[]> = {};
    for (const m of latest.matchAll(/when '(\w+)' then array\[([^\]]*)\]/g)) db[m[1]!] = m[2]!.split(",").map((x) => x.trim().replace(/'/g, ""));
    for (const [event, channels] of Object.entries(screen)) expect([...(db[event] ?? [])].sort()).toEqual([...channels].sort());
  });
});

describe("audit fixes (static checks)", () => {
  const priv = readFileSync(new URL("../../supabase/migrations/20261031090000_function_privileges.sql", import.meta.url), "utf8");
  const reads = readFileSync(new URL("../../supabase/migrations/20261031100000_broadcast_reads_without_writes.sql", import.meta.url), "utf8");
  it("signed-out visitors lose access to every server function, except a short list", () => {
    expect(priv).toMatch(/revoke execute on function %s from public, anon/);
    expect(priv).toMatch(/has_function_privilege\('authenticated', r\.oid, 'EXECUTE'\)/);   // never grants signed-in users anything they didn't already have
    expect(priv).not.toMatch(/grant execute on all functions/);
    expect(priv).toMatch(/'phone_is_valid', 'country_payment_methods_available', 'caller_is_platform_admin'/);
    expect(priv).toMatch(/alter default privileges in schema public revoke execute on functions from public, anon/);
  });
  it("the polled feed functions only read", () => {
    for (const name of ["my_broadcast_feed", "my_broadcasts"]) {
      const i = reads.indexOf(`function ${name}(`); const body = reads.slice(i, reads.indexOf("end $$;", i));
      expect(body).toMatch(/language plpgsql stable/);
      expect(body).not.toMatch(/_sweep_broadcasts|\bupdate\b|\binsert\b|\bdelete\b/);
    }
    expect(reads).toMatch(/cron\.schedule\('sweep-broadcasts'/);
  });
});
