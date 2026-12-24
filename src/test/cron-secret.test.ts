import { describe, expect, it, vi } from "vitest";
import { isValidCronRequest } from "../../supabase/functions/_shared/cronSecret";

describe("Vault-backed cron authentication", () => {
  it("accepts only a secret confirmed by the database verifier", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const req = new Request("https://example.test/worker", { headers: { "x-cron-secret": "a".repeat(64) } });
    expect(await isValidCronRequest(req, { rpc })).toBe(true);
    expect(rpc).toHaveBeenCalledWith("verify_cron_secret", { p_secret: "a".repeat(64) });
  });

  it("rejects a missing secret without calling the verifier", async () => {
    const rpc = vi.fn();
    expect(await isValidCronRequest(new Request("https://example.test/worker"), { rpc })).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("fails closed when the database verifier errors or rejects the secret", async () => {
    const failed = vi.fn().mockResolvedValue({ data: null, error: new Error("database unavailable") });
    const rejected = vi.fn().mockResolvedValue({ data: false, error: null });
    const req = new Request("https://example.test/worker", { headers: { "x-cron-secret": "wrong" } });
    expect(await isValidCronRequest(req, { rpc: failed })).toBe(false);
    expect(await isValidCronRequest(req, { rpc: rejected })).toBe(false);
  });
});
