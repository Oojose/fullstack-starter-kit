import { describe, it, expect } from "vitest";
import { passwordStrength, isEmail } from "../app/auth/passwordStrength";
import { normalizeUsername, usernameProblem } from "../app/auth/identifier";
import { isServiceRoleBearer } from "../../supabase/functions/_shared/requireServiceRole";
import { authenticatedUserId } from "../../supabase/functions/_shared/authGuard";

describe("password strength meter", () => {
  it("short passwords are always 'Too short', whatever they contain", () => { expect(passwordStrength("Aa1!").score).toBe(0); expect(passwordStrength("").label).toBe(""); });
  it("common or repeated passwords stay weak", () => { expect(passwordStrength("password").score).toBe(1); expect(passwordStrength("aaaaaaaaaaaa").score).toBe(1); });
  it("length and variety raise the score", () => { expect(passwordStrength("correct horse battery").score).toBeGreaterThan(1); expect(passwordStrength("Tr0ub4dor&3-horse").score).toBe(4); });
  it("email check", () => { expect(isEmail("a@b.co")).toBe(true); expect(isEmail(" a@b.co ")).toBe(true); expect(isEmail("a@b")).toBe(false); expect(isEmail("a b@c.de")).toBe(false); });
});

const g = globalThis as unknown as { fetch: typeof fetch };
describe("unauthenticated function requests are rejected by the shared caller guard", () => {
  it("returns no caller identity when Supabase Auth has no user for a missing or invalid bearer token", async () => {
    for (const result of [
      { data: { user: null }, error: null },
      { data: { user: null }, error: new Error("Invalid JWT") },
    ]) {
      await expect(authenticatedUserId({ getUser: async () => result })).resolves.toBeNull();
    }
  });
  it("returns a caller id only after Supabase Auth validates the token", async () => {
    await expect(authenticatedUserId({ getUser: async () => ({ data: { user: { id: "verified-user" } }, error: null }) })).resolves.toBe("verified-user");
  });
});

describe("service-role bearer guard — internal functions are not callable with the public anon key", () => {
  const req = (auth?: string) => new Request("https://x/f", { headers: auth ? { Authorization: auth } : {} });
  it("accepts only the configured service-role bearer", () => {
    expect(isServiceRoleBearer(req("Bearer srv-key"), "srv-key")).toBe(true);
    expect(isServiceRoleBearer(req(), "srv-key")).toBe(false);
    expect(isServiceRoleBearer(req("Bearer anon-key"), "srv-key")).toBe(false);
    expect(isServiceRoleBearer(req("Bearer srv-key2"), "srv-key")).toBe(false);
    expect(isServiceRoleBearer(req("srv-key"), "srv-key")).toBe(false);
  });
  it("fails closed when the service-role key is not configured", () => {
    expect(isServiceRoleBearer(req("Bearer "), undefined)).toBe(false);
    expect(isServiceRoleBearer(req(), undefined)).toBe(false);
  });
});

describe("email registration usernames", () => {
  it("normalizes a Nigerian phone-shaped username to E.164 without treating it as contact verification", () => {
    expect(normalizeUsername("0803 123 4567")).toBe("+2348031234567");
    expect(usernameProblem("0803 123 4567")).toBe(null);
  });
  it("accepts international phone-style handles and ordinary usernames", () => {
    expect(normalizeUsername("+447700900123")).toBe("+447700900123");
    expect(usernameProblem("+447700900123")).toBe(null);
    expect(usernameProblem("zuma_store")).toBe(null);
  });
  it("still rejects malformed and reserved usernames", () => {
    expect(usernameProblem("12")).toBeTruthy();
    expect(usernameProblem("admin")).toBeTruthy();
    expect(usernameProblem("bad handle")).toBeTruthy();
  });
});
