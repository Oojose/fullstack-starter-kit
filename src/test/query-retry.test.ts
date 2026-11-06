import { describe, it, expect } from "vitest";
import { shouldRetry } from "../lib/queryRetry";
import { RepositoryError } from "../lib/repositories/errors";

describe("query retry policy", () => {
  it("retries a network failure twice, then stops", () => {
    const e = new RepositoryError("offline", "network");
    expect([shouldRetry(0, e), shouldRetry(1, e), shouldRetry(2, e)]).toEqual([true, true, false]);
  });
  it("never retries a refusal: signed out, not allowed, invalid, business rule, not configured", () => {
    for (const kind of ["auth", "authorization", "validation", "business", "not_configured"] as const) expect(shouldRetry(0, new RepositoryError("no", kind))).toBe(false);
  });
  it("retries an unknown thrown value (a failed fetch) a limited number of times", () => {
    expect(shouldRetry(0, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetry(2, new TypeError("Failed to fetch"))).toBe(false);
  });
});
