import { describe, expect, it } from "vitest";
import { identityNameMatches, normalizeIdentityName } from "../../supabase/functions/_shared/identityName";

describe("EscrowPay identity name normalization", () => {
  it("normalizes accented characters without losing the base letters", () => {
    expect(normalizeIdentityName("José Núñez")).toBe("jose nunez");
    expect(identityNameMatches("José Núñez", "Jose Nunez")).toBe(true);
  });

  it("matches all-caps provider names to mixed-case profile names", () => {
    expect(normalizeIdentityName("BOLA OKOYE")).toBe("bola okoye");
    expect(identityNameMatches("Bola Okoye", "BOLA OKOYE")).toBe(true);
  });

  it("treats whitespace and word order consistently while rejecting different names", () => {
    expect(identityNameMatches("  Bola   Okoye ", "Okoye Bola")).toBe(true);
    expect(identityNameMatches("Bola Okoye", "Cola Okoye")).toBe(false);
  });

  it("never treats two missing or empty names as a successful match", () => {
    expect(identityNameMatches("", "")).toBe(false);
    expect(identityNameMatches(null, "Bola Okoye")).toBe(false);
  });
});
