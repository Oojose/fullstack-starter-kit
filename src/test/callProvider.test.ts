import { describe, it, expect, vi } from "vitest";
import { callConfig, checkProvider } from "../shared/callProvider";

const env = (values: Record<string, string>) => ({ get: (key: string) => values[key] });

describe("Daily provider readiness", () => {
  const cfg = () => callConfig(env({ DAILY_API_KEY: "test-key", DAILY_DOMAIN: "tes" }))!;

  it("confirms a valid key and matching domain", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ domain_name: "tes" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await checkProvider(cfg())).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith("https://api.daily.co/v1/", {
        method: "GET",
        headers: { Authorization: "Bearer test-key" },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("fails closed for an invalid key, mismatched domain, or network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("unauthorized", { status: 401 })));
    try { expect(await checkProvider(cfg())).toBe(false); } finally { vi.unstubAllGlobals(); }

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ domain_name: "other" }), { status: 200 })));
    try { expect(await checkProvider(cfg())).toBe(false); } finally { vi.unstubAllGlobals(); }

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })));
    try { expect(await checkProvider(cfg())).toBe(false); } finally { vi.unstubAllGlobals(); }

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
    try { expect(await checkProvider(cfg())).toBe(false); } finally { vi.unstubAllGlobals(); }
  });
});
