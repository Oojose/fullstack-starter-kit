import { describe, it, expect } from "vitest";
import { buildEmailRequest, classifyEmailFailure, emailConfig, isEmail } from "../../supabase/functions/_shared/emailProvider";
import { escapeHtml, receiptEmail } from "../../supabase/functions/_shared/receiptEmail";
import type { ReceiptLine } from "../shared/fees";

const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });
const msg = { to: "ada@example.com", subject: "Hello", html: "<p>Hi</p>", text: "Hi", idempotencyKey: "k1" };

describe("email provider choice", () => {
  it("is off unless a key AND a sender address are set", () => {
    expect(emailConfig(env({}))).toBeNull();
    expect(emailConfig(env({ RESEND_API_KEY: "re_x" }))).toBeNull();
    expect(emailConfig(env({ EMAIL_FROM: "receipts@example.com" }))).toBeNull();
    expect(emailConfig(env({ RESEND_API_KEY: "re_x", EMAIL_FROM: "not an address" }))).toBeNull();
  });
  it("prefers Resend, falls back to Brevo", () => {
    expect(emailConfig(env({ RESEND_API_KEY: "re_x", BREVO_API_KEY: "xk", EMAIL_FROM: "a@example.com" }))?.provider).toBe("resend");
    expect(emailConfig(env({ BREVO_API_KEY: "xk", EMAIL_FROM: "a@example.com" }))?.provider).toBe("brevo");
    expect(emailConfig(env({ BREVO_API_KEY: "xk", EMAIL_FROM: "a@example.com" }))?.fromName).toBe("TES");
  });
});

describe("email requests", () => {
  const resend = emailConfig(env({ RESEND_API_KEY: "re_x", EMAIL_FROM: "receipts@example.com", EMAIL_FROM_NAME: "TES Receipts" }))!;
  const brevo = emailConfig(env({ BREVO_API_KEY: "xk", EMAIL_FROM: "receipts@example.com" }))!;
  it("builds a Resend request with an idempotency key and the key only in the Authorization header", () => {
    const r = buildEmailRequest(resend, msg);
    expect(r.url).toBe("https://api.resend.com/emails");
    expect(r.headers["Idempotency-Key"]).toBe("k1");
    expect(r.headers.Authorization).toBe("Bearer re_x");
    expect(JSON.stringify(r.body)).not.toContain("re_x");
    expect(r.body.from).toBe("TES Receipts <receipts@example.com>");
  });
  it("builds a Brevo request", () => {
    const r = buildEmailRequest(brevo, msg);
    expect(r.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(r.headers["api-key"]).toBe("xk");
    expect(r.body.to).toEqual([{ email: "ada@example.com" }]);
  });
  it("keeps line breaks out of headers-bound fields", () => {
    const r = buildEmailRequest(resend, { ...msg, subject: "Hi\r\nBcc: evil@example.com" });
    expect(String(r.body.subject)).not.toMatch(/[\r\n]/);
  });
  it("retries rate limits and server errors, gives up on the rest", () => {
    expect(classifyEmailFailure(429).permanent).toBe(false);
    expect(classifyEmailFailure(503).permanent).toBe(false);
    expect(classifyEmailFailure(422).permanent).toBe(true);
    expect(classifyEmailFailure(401).permanent).toBe(true);
  });
  it("validates addresses", () => {
    expect(isEmail("ada@example.com")).toBe(true);
    for (const bad of ["", "ada", "ada@", "a b@example.com", "ada@example.com, eve@example.com", "<x>@example.com", null, undefined]) expect(isEmail(bad)).toBe(false);
  });
});

describe("receipt email", () => {
  const lines: ReceiptLine[] = [
    { key: "deal_value", label: "Deal value", amountMinor: 100_000_00, kind: "credit" },
    { key: "service_charge", label: "TES service charge", amountMinor: 0, kind: "debit", note: "Free: this was your first deal." },
    { key: "delivery_share", label: "Delivery fee (your share)", amountMinor: 2_000_00, kind: "debit" },
  ];
  const base = { receiptNo: "TES-2026-000001", role: "seller" as const, currency: "NGN", lines, totalMinor: 98_000_00, totalLabel: "Paid to your TES balance", itemSummary: "Rice", orderRef: "ABCD1234", issuedAt: "2026-11-03T10:00:00Z", appUrl: "https://app.example.com" };
  it("shows a free service charge as Free and the totals in the text version", () => {
    const m = receiptEmail(base);
    expect(m.subject).toBe("Your TES receipt TES-2026-000001");
    expect(m.text).toContain("TES service charge: Free (Free: this was your first deal.)");
    expect(m.text).toContain("Paid to your TES balance");
    expect(m.text).toContain("https://app.example.com/seller/wallet?tab=receipts");
  });
  it("escapes anything a person typed", () => {
    const m = receiptEmail({ ...base, itemSummary: `<img src=x onerror=alert(1)> & "co"` });
    expect(m.html).not.toContain("<img");
    expect(m.html).toContain("&lt;img");
    expect(escapeHtml(`<a href="x">'&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;");
  });
  it("leaves the link out when no public app address is configured", () => {
    const m = receiptEmail({ ...base, appUrl: null });
    expect(m.text).not.toContain("http");
    expect(m.html).not.toContain("View this receipt");
  });
});
