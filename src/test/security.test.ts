import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { applySecurityHeaders, CSP, ENFORCE_CSP, SECURITY_HEADERS } from "../lib/security-headers";
import { safeExternalUrl, safeImageDataUrl } from "../lib/safe-url";

describe("security headers", () => {
  const res = applySecurityHeaders(new Response("<html>ok</html>", { status: 201, headers: { "content-type": "text/html", "x-powered-by": "x", server: "y" } }));
  it("adds every baseline header and keeps status, body and content type", async () => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(res.headers.get(k)).toBe(v);
    expect(res.status).toBe(201); expect(await res.text()).toBe("<html>ok</html>"); expect(res.headers.get("content-type")).toBe("text/html");
  });
  it("removes server-identifying headers", () => { expect(res.headers.get("x-powered-by")).toBeNull(); expect(res.headers.get("server")).toBeNull(); });
  it("sends the CSP in report-only mode until it has been observed against the running app", () => {
    expect(ENFORCE_CSP).toBe(false);
    expect(res.headers.get("Content-Security-Policy-Report-Only")).toBe(CSP); expect(res.headers.get("Content-Security-Policy")).toBeNull();
  });
  it("the policy closes the dangerous doors", () => {
    for (const d of ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-src 'none'", "upgrade-insecure-requests"]) expect(CSP).toContain(d);
    expect(CSP).toContain("connect-src 'self' https://*.supabase.co");
    expect(CSP.includes("script-src 'self' 'unsafe-inline'")).toBe(true);
    expect(/script-src[^;]*\*/.test(CSP.split(";").find((x) => x.includes("script-src"))!)).toBe(false);   // no wildcard script sources
  });
  it("HSTS covers two years and subdomains", () => { expect(SECURITY_HEADERS["Strict-Transport-Security"]).toMatch(/max-age=63072000; includeSubDomains/); });
  it("protocol upgrades (101) pass through untouched", () => {
    const up = { status: 101, headers: new Headers(), body: null } as unknown as Response;
    expect(applySecurityHeaders(up)).toBe(up);
  });
});

describe("safe URLs", () => {
  it("allows https and tg, rejects script-capable and malformed schemes", () => {
    expect(safeExternalUrl("https://t.me/bot?start=abc")).toBe("https://t.me/bot?start=abc");
    expect(safeExternalUrl("tg://resolve?domain=x")).toMatch(/^tg:/);
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "http://insecure.example", "//evil.example", "not a url", "", null, undefined, 42, "https://" + "a".repeat(3000)]) expect(safeExternalUrl(bad)).toBeNull();
  });
  it("only renders raster data-URL images", () => {
    expect(safeImageDataUrl("data:image/png;base64,iVBORw0KGgo=")).toBeTruthy();
    for (const bad of ["data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PHNjcmlwdD4=", "https://x/y.png", "data:image/png;base64,abc<script>", null, 5]) expect(safeImageDataUrl(bad)).toBeNull();
  });
});

describe("CORS", () => {
  const load = async (origin?: string) => {
    (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: (k: string) => (k === "ALLOWED_ORIGIN" ? origin : undefined) } };
    return (await import(`../../supabase/functions/_shared/cors.ts?o=${origin ?? "none"}`)).CORS_HEADERS as Record<string, string>;
  };
  it("defaults to * for development and previews", async () => { const h = await load(undefined); expect(h["Access-Control-Allow-Origin"]).toBe("*"); expect(h["Vary"]).toBeUndefined(); });
  it("pins the origin when ALLOWED_ORIGIN is set", async () => { const h = await load("https://app.example.com"); expect(h["Access-Control-Allow-Origin"]).toBe("https://app.example.com"); expect(h["Vary"]).toBe("Origin"); });
  it("never allows credentials", async () => { expect((await load("https://a.example"))["Access-Control-Allow-Credentials"]).toBeUndefined(); });
});

describe("seller pickup coordinates stay private", () => {
  const src = readFileSync(new URL("../lib/repositories/sellers.ts", import.meta.url), "utf8");
  it("the storefront read goes through seller_card, which never returns the exact coordinates", () => {
    expect(src).toContain('rpc("seller_card"');
    const sql = readFileSync(new URL("../../supabase/migrations/20261104100000_close_seller_directory.sql", import.meta.url), "utf8");
    const card = sql.slice(sql.indexOf("function public.seller_card"), sql.indexOf("function public.my_trading_partners"));
    expect(card.length).toBeGreaterThan(100);
    expect(card).not.toMatch(/pickup_latitude|pickup_longitude/);
    expect(card).toContain("pickup_city");
  });
  it("no seller query uses select(\"*\") (it would request the protected columns and fail)", () => {
    expect(src).not.toMatch(/seller_profiles"\)\.select\("\*/);
  });
  it("a seller reads their own coordinates only through my_pickup()", () => { expect(src).toContain('rpc("my_pickup")'); });
});
