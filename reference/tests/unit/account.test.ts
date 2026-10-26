import { describe, expect, test } from "bun:test";
import { passwordProblem } from "../../src/lib/passwordPolicy";

describe("passwordProblem", () => {
  test("rejects short passwords", () => expect(passwordProblem("abc123", "abc123")).toMatch(/at least/));
  test("needs a letter and a number", () => {
    expect(passwordProblem("abcdefghijkl", "abcdefghijkl")).toMatch(/letter and one number/);
    expect(passwordProblem("1234567890123", "1234567890123")).toMatch(/letter and one number/);
  });
  test("must match confirmation", () => expect(passwordProblem("abcdefghij1", "abcdefghij2")).toMatch(/match/));
  test("accepts a valid password", () => expect(passwordProblem("abcdefghij1", "abcdefghij1")).toBeNull());
});
