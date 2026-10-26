import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { verifyMetaSignature } from "../../supabase/functions/_shared/webhookSignature";

const body = '{"entry":[{"changes":[]}]}';
const sig = (s: string, b = body) => "sha256=" + createHmac("sha256", s).update(b).digest("hex");

describe("verifyMetaSignature", () => {
  test("accepts a correct signature", async () => expect(await verifyMetaSignature("secret", sig("secret"), body)).toBe(true));
  test("rejects a wrong secret, a tampered body, a missing header and a missing secret", async () => {
    expect(await verifyMetaSignature("secret", sig("other"), body)).toBe(false);
    expect(await verifyMetaSignature("secret", sig("secret"), body + " ")).toBe(false);
    expect(await verifyMetaSignature("secret", null, body)).toBe(false);
    expect(await verifyMetaSignature(undefined, sig("secret"), body)).toBe(false);
    expect(await verifyMetaSignature("secret", "sha256=zz", body)).toBe(false);
    expect(await verifyMetaSignature("secret", "nonsense", body)).toBe(false);
  });
});
