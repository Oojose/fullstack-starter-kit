import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";
import { parseIdentifier, usernameProblem } from "../app/auth/identifier";

describe("phone or email", () => {
  it("reads Nigerian phone numbers in any common format", () => {
    for (const p of ["0803 123 4567", "08031234567", "2348031234567", "+234 803 123 4567"]) expect(parseIdentifier(p)).toEqual({ kind: "phone", phone: "+2348031234567" });
  });
  it("reads emails", () => { expect(parseIdentifier(" ada@example.com ")).toEqual({ kind: "email", email: "ada@example.com" }); });
  it("rejects anything else", () => { for (const bad of ["", "ada", "0603 123 4567", "ada@", "12345"]) expect(parseIdentifier(bad)).toBeNull(); });
});

describe("usernames", () => {
  it("accepts ordinary names", () => { for (const ok of ["ada_stores", "Ada_Stores", "kola99", "abc"]) expect(usernameProblem(ok)).toBeNull(); });
  it("rejects bad shapes", () => { for (const bad of ["ab", "1ada", "ada stores", "ada-stores", "a".repeat(21), ""]) expect(usernameProblem(bad)).not.toBeNull(); });
  it("accepts phone numbers as chosen usernames without treating them as verified contact numbers", () => {
    for (const handle of ["0803 123 4567", "08031234567", "+2348031234567"]) expect(usernameProblem(handle)).toBeNull();
  });
  it("rejects names that pose as TES or staff", () => { for (const bad of ["admin", "admin1", "support_team", "tes_admin", "tesofficial", "help"]) expect(usernameProblem(bad)).not.toBeNull(); });
  it("allows names that merely start with those letters", () => { expect(usernameProblem("helpful_ada")).toBeNull(); expect(usernameProblem("rooted")).toBeNull(); });
  it("agrees with the database rule", () => {
    const sql = readFixture("../../supabase/migrations/20261207160000_email_registration_and_inbox_realtime.sql");
    expect(sql).toContain("p ~ '^'");
    expect(sql).toContain("[1-9][0-9]{7,14}$");
    expect(sql).toContain("p ~ '^\\+[1-9][0-9]{7,14}$'");
    expect(sql).toContain("(admin|administrator|root|support|help|official|moderator|staff|system|null|undefined)(_|[0-9]*$)");
  });
});
