import { describe, expect, it } from "vitest";
import { identityNameMatches, normalizeIdentityName } from "../../supabase/functions/_shared/identityName";

describe("EscrowPay verified identity name matching", () => {
  it("matches accented profile names to unaccented provider names", () => {
    expect(identityNameMatches("José Álvarez", "Jose Alvarez")).toBe(true);
  });

  it("matches all-caps provider names without changing identity", () => {
    expect(identityNameMatches("Ada Lovelace", "ADA LOVELACE")).toBe(true);
  });

  it("matches names when the provider returns a different word order", () => {
    expect(identityNameMatches("Grace Brewster Hopper", "Hopper, Grace Brewster")).toBe(true);
  });

  it("normalizes punctuation and repeated whitespace consistently", () => {
    expect(normalizeIdentityName("  Jean-Luc   Picard  ")).toBe("jean luc picard");
    expect(identityNameMatches("Jean-Luc Picard", "PICARD, Jean Luc")).toBe(true);
  });

  it("does not accept a partial or different legal name", () => {
    expect(identityNameMatches("Ada Lovelace", "Ada Byron")).toBe(false);
    expect(identityNameMatches("Ada Lovelace", "Ada")).toBe(false);
  });

  it("fails closed for empty names", () => {
    expect(identityNameMatches("", "Ada Lovelace")).toBe(false);
    expect(identityNameMatches("Ada Lovelace", "")).toBe(false);
    expect(identityNameMatches(null, "Ada Lovelace")).toBe(false);
  });
});
