import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { seenSummary, hasUnseenByMe } from "../lib/seenBy";

const ada = { userId: "a", name: "Ada" }, bayo = { userId: "b", name: "Bayo" };
describe("seenSummary", () => {
  it("not seen yet is one grey tick", () => expect(seenSummary("me", [])).toEqual({ tick: "sent", text: "Not seen yet" }));
  it("names who has seen it, with green ticks", () => expect(seenSummary("me", [ada, bayo])).toEqual({ tick: "read", text: "Seen by Ada, Bayo" }));
  it("the author opening their own statement does not count", () => expect(seenSummary("a", [ada]).tick).toBe("sent"));
});
describe("hasUnseenByMe", () => {
  const entry = (authorId: string, seenBy = [] as typeof ada[]) => ({ authorId, seenBy });
  it("true when someone else's statement has not been opened by me", () => expect(hasUnseenByMe([entry("a")], "me")).toBe(true));
  it("false once I have", () => expect(hasUnseenByMe([entry("a", [{ userId: "me", name: "Me" }])], "me")).toBe(false));
  it("my own statements never need reading", () => expect(hasUnseenByMe([entry("me")], "me")).toBe(false));
  it("false when I am not signed in", () => expect(hasUnseenByMe([entry("a")], null)).toBe(false));
});
describe("migration", () => {
  const sql = readFileSync("supabase/migrations/20261106100000_dispute_entry_reads.sql", "utf8");
  it("lets people record only their own read, of what they can see", () => expect(sql).toMatch(/with check \(user_id = auth\.uid\(\) and exists \(select 1 from dispute_entries/));
  it("is insert-only", () => { expect(sql).toContain("dispute_entry_reads_append_only"); expect(sql).toMatch(/revoke update, delete, truncate on dispute_entry_reads/); });
  it("the function runs as the caller, so a stranger records nothing", () => { expect(sql).not.toMatch(/security definer/i); expect(sql).toMatch(/e\.author_id <> auth\.uid\(\)/); });
  it("covers order and sourcing disputes", () => expect(sql).toMatch(/e\.order_id = p_subject or e\.sourcing_request_id = p_subject/));
  it("sourcing messages have the same insert-only read table", () => {
    const sql2 = readFileSync("supabase/migrations/20261106110000_sourcing_message_reads.sql", "utf8");
    expect(sql2).toMatch(/with check \(user_id = auth\.uid\(\) and exists \(select 1 from sourcing_messages/);
    expect(sql2).toMatch(/revoke update, truncate on sourcing_message_reads/);
    expect(sql2).not.toMatch(/security definer/i);
  });
  it("the sourcing chat records and shows reads", () => {
    const ui = readFileSync("src/features/sourcing/Collaboration.tsx", "utf8");
    expect(ui).toContain("markMessagesRead(requestId)"); expect(ui).toContain("<MessageTicks");
  });
});
