import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { tickState } from "../lib/ticks";

const base = { sentByMe: true };
describe("tickState", () => {
  it("shows nothing on other people's messages", () => expect(tickState({ sentByMe: false, readAt: "x" })).toBe("none"));
  it("sent -> delivered -> read", () => {
    expect(tickState(base)).toBe("sent");
    expect(tickState({ ...base, deliveredAt: "t" })).toBe("delivered");
    expect(tickState({ ...base, deliveredAt: "t", readAt: "t" })).toBe("read");
  });
  it("read wins even if delivered_at is missing", () => expect(tickState({ ...base, readAt: "t" })).toBe("read"));
  it("failed wins over everything", () => expect(tickState({ ...base, deliveredAt: "t", failedAt: "t" })).toBe("failed"));
});

describe("receipts migration", () => {
  const sql = readFileSync("supabase/migrations/20261105100000_message_receipts.sql", "utf8");
  it("never marks my own or system messages", () => {
    expect(sql).toMatch(/sender_user_id is distinct from v_uid/);
    expect(sql).toMatch(/direction <> 'system'/);
  });
  it("requires membership and is not callable anonymously", () => {
    expect(sql).toMatch(/conversation_participants/);
    expect(sql).toMatch(/revoke all on function[^;]*from public, anon/);
  });
  it("only fills empty timestamps", () => {
    expect(sql).toMatch(/read_at is null/);
    expect(sql).toMatch(/delivered_at is null/);
  });
});
