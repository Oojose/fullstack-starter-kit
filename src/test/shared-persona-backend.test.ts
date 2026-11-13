import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

const migrations = readdirSync("supabase/migrations")
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(`supabase/migrations/${name}`, "utf8"))
  .join("\n");

describe("shared persona backend wiring", () => {
  it("defines the role and buyer broadcast RPCs used by the shared UI", () => {
    for (const fn of ["my_roles", "add_my_role", "switch_my_role", "my_broadcasts", "my_broadcast_feed", "my_trading_partners"]) {
      expect(migrations).toMatch(new RegExp(`create or replace function (?:public\\.)?${fn}\\s*\\(`, "i"));
    }
  });

  it("keeps broadcast data behind row-level security and authenticated RPC grants", () => {
    expect(migrations).toMatch(/alter table order_broadcasts enable row level security/i);
    expect(migrations).toMatch(/alter table broadcast_recipients enable row level security/i);
    expect(migrations).toMatch(/create policy order_broadcasts_select_buyer/i);
    expect(migrations).toMatch(/create policy broadcast_recipients_select_own/i);
    expect(migrations).toMatch(/revoke all on function public\.my_broadcasts\(\) from public, anon/i);
    expect(migrations).toMatch(/grant execute on function public\.my_broadcasts\(\) to authenticated, service_role/i);
  });

  it("restores message and evidence read-receipt RPCs without public execution", () => {
    for (const fn of ["mark_messages_delivered", "mark_conversation_read", "mark_dispute_entries_read", "mark_sourcing_messages_read"]) {
      expect(migrations).toContain(`function public.${fn}`);
    }
    expect(migrations).toMatch(/revoke all on function public\.mark_messages_delivered\(\), public\.mark_conversation_read\(uuid\) from public, anon/i);
  });

  it("restores transporter address-book flows without enabling automatic payouts", () => {
    expect(migrations).toMatch(/create table if not exists public\\.known_transporters/i);
    expect(migrations).toMatch(/create or replace function public\\.my_transporters\\(\\)/i);
    expect(migrations).toMatch(/create or replace function public\\.find_transporter\\(p_phone text\\)/i);
    expect(migrations).toMatch(/create or replace function public\\.order_transporter_payout\\(p_order uuid\\)/i);
    expect(migrations).toMatch(/'autoPayout', false/i);
  });

  it("does not restore the broad seller directory policy", () => {
    expect(migrations).toMatch(/create policy seller_profiles_select_related/i);
    expect(migrations).toMatch(/drop policy if exists seller_profiles_select_all on seller_profiles/i);
    expect(migrations).toMatch(/revoke all on function public\.profiles_hold_role\(\) from public, anon, authenticated/i);
    expect(migrations).toMatch(/alter function public\.profiles_hold_role\(\) set search_path = public, pg_temp/i);
  });
});
