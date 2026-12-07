import { describe, it, expect, vi } from "vitest";
import { callConfig, checkProvider, roomNameFor, roomBody, tokenBody, joinUrl, startCallProblem, joinProblem, callRecord, ROOM_LIFETIME_SECONDS } from "../../supabase/functions/_shared/callProvider";
const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });
describe("in-app call rules", () => {
  it("is off unless configured; normalizes the domain", () => {
    expect(callConfig(env({ DAILY_API_KEY: "k" }))).toBeNull();
    expect(callConfig(env({ DAILY_API_KEY: "k", DAILY_DOMAIN: "https://tes.daily.co/" }))?.domain).toBe("tes");
  });
  it("checks the Daily API key and configured domain before enabling calls", async () => {
    const cfg = callConfig(env({ DAILY_API_KEY: "secret-test-key", DAILY_DOMAIN: "tes" }))!;
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ domain_name: "tes" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await checkProvider(cfg)).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith("https://api.daily.co/v1/", {
        method: "GET",
        headers: { Authorization: "Bearer secret-test-key" },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("fails closed for an invalid key, a mismatched domain, or a network error", async () => {
    const cfg = callConfig(env({ DAILY_API_KEY: "secret-test-key", DAILY_DOMAIN: "tes" }))!;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("unauthorized", { status: 401 })));
    try { expect(await checkProvider(cfg)).toBe(false); } finally { vi.unstubAllGlobals(); }
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ domain_name: "other" }), { status: 200 })));
    try { expect(await checkProvider(cfg)).toBe(false); } finally { vi.unstubAllGlobals(); }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
    try { expect(await checkProvider(cfg)).toBe(false); } finally { vi.unstubAllGlobals(); }
  });
  it("rooms are private, short-lived, audio-only when asked; tokens never outlive the room", () => {
    const r = roomBody({ name: "tes-abc", kind: "audio", nowSeconds: 1000 });
    expect(r).toMatchObject({ privacy: "private", properties: { exp: 1000 + ROOM_LIFETIME_SECONDS, start_video_off: true, enable_chat: false, eject_at_room_exp: true } });
    const t = tokenBody({ room: "tes-abc", userName: "A".repeat(100), kind: "video", nowSeconds: 1000, roomExp: 1000 + 600 });
    expect(t.properties.exp).toBe(1600); expect(t.properties.user_name.length).toBe(60); expect(t.properties.is_owner).toBe(false);
    expect(tokenBody({ room: "r", userName: "x", kind: "video", nowSeconds: 0, roomExp: 99999 }).properties.exp).toBe(1800);
  });
  it("room names are derived from the session id and fit the provider's limits", () => {
    const n = roomNameFor("11111111-2222-3333-4444-555555555555"); expect(n).toMatch(/^tes-[a-z0-9]+$/); expect(n.length).toBeLessThanOrEqual(40);
    expect(joinUrl({ apiKey: "k", domain: "tes", baseUrl: "" }, n, "a b")).toBe(`https://tes.daily.co/${n}?t=a%20b`);
  });
  it("only participants can start or join, and closed orders can't start calls", () => {
    expect(startCallProblem({ userId: "x", participants: ["a", "b"], subjectStatus: "FUNDED" })).toMatch(/not part/);
    expect(startCallProblem({ userId: "a", participants: ["a", null, undefined], subjectStatus: "FUNDED" })).toMatch(/nobody else/);
    expect(startCallProblem({ userId: "a", participants: ["a", "b"], subjectStatus: "SETTLED" })).toMatch(/closed/);
    expect(startCallProblem({ userId: "a", participants: ["a", "b", "c"], subjectStatus: "SHIPPED" })).toBeNull();
    const s = { status: "ringing" as const, expiresAt: "2026-01-01T01:00:00Z", participants: ["a", "b"] };
    expect(joinProblem(s, "z", new Date("2026-01-01T00:10:00Z"))).toMatch(/not part/);
    expect(joinProblem({ ...s, status: "ended" }, "a", new Date("2026-01-01T00:10:00Z"))).toMatch(/ended/);
    expect(joinProblem(s, "a", new Date("2026-01-01T01:00:01Z"))).toMatch(/expired/);
    expect(joinProblem(s, "b", new Date("2026-01-01T00:10:00Z"))).toBeNull();
  });
  it("a call nobody answered is never recorded as completed", () => {
    expect(callRecord({ answeredAt: null, startedAt: "2026-01-01T00:00:00Z" }, new Date("2026-01-01T00:05:00Z"))).toEqual({ outcome: "no_answer", durationSeconds: 0 });
    expect(callRecord({ answeredAt: "2026-01-01T00:01:00Z", startedAt: "2026-01-01T00:00:00Z" }, new Date("2026-01-01T00:06:30Z"))).toEqual({ outcome: "completed", durationSeconds: 330 });
  });
});
