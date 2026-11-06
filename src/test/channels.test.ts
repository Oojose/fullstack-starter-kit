import { describe, it, expect } from "vitest";
import { vapidConfig, pushPayload, classifyPushStatus } from "../../supabase/functions/_shared/pushMessage";
import { smsConfig, smsText, buildTwilioRequest, classifyTwilio } from "../../supabase/functions/_shared/smsProvider";
import { notificationEmail } from "../../supabase/functions/_shared/notificationEmail";

const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });

describe("web push", () => {
  it("is off until the key pair and a contact are all set", () => {
    expect(vapidConfig(env({}))).toBeNull();
    expect(vapidConfig(env({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b" }))).toBeNull();
    expect(vapidConfig(env({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "ops@tes.example" }))).toBeNull();   // must be mailto: or https:
    expect(vapidConfig(env({ VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "mailto:ops@tes.example" }))).toEqual({ publicKey: "a", privateKey: "b", subject: "mailto:ops@tes.example" });
  });
  it("builds a small payload and only ever opens a path inside the app", () => {
    const p = JSON.parse(pushPayload({ notificationId: "n1", title: "T".repeat(200), body: "line one\n\nline two " + "x".repeat(500), url: "/buyer/orders/1" }));
    expect(p.tag).toBe("n1"); expect(p.title.length).toBeLessThanOrEqual(80); expect(p.body.length).toBeLessThanOrEqual(180); expect(p.body).not.toContain("\n"); expect(p.url).toBe("/buyer/orders/1");
    expect(JSON.parse(pushPayload({ notificationId: "n", title: "t", body: "b", url: "https://evil.example" })).url).toBe("/");
    expect(JSON.parse(pushPayload({ notificationId: "n", title: "t", body: "b", url: null })).url).toBe("/");
  });
  it("forgets devices the push service says are gone, retries outages, and stops on a bad request", () => {
    expect(classifyPushStatus(410)).toEqual({ gone: true, permanent: true });
    expect(classifyPushStatus(404).gone).toBe(true);
    expect(classifyPushStatus(429)).toEqual({ gone: false, permanent: false });
    expect(classifyPushStatus(503).permanent).toBe(false);
    expect(classifyPushStatus(0).permanent).toBe(false);
    expect(classifyPushStatus(401)).toEqual({ gone: false, permanent: true });
  });
});

describe("SMS (Twilio)", () => {
  it("needs credentials and a sender", () => {
    expect(smsConfig(env({ TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t" }))).toBeNull();
    expect(smsConfig(env({ TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "TES" }))?.from).toBe("TES");
    expect(smsConfig(env({ TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_MESSAGING_SERVICE_SID: "MG1" }))?.messagingServiceSid).toBe("MG1");
  });
  it("prefers the messaging service and sends the message form-encoded with basic auth", () => {
    const cfg = { accountSid: "AC1", authToken: "tok", messagingServiceSid: "MG1", from: "TES" };
    const r = buildTwilioRequest(cfg, "+2348031234567", "hello");
    const form = new URLSearchParams(r.body);
    expect(r.url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json");
    expect(form.get("MessagingServiceSid")).toBe("MG1"); expect(form.get("From")).toBeNull(); expect(form.get("To")).toBe("+2348031234567");
    expect(r.headers.Authorization).toBe(`Basic ${btoa("AC1:tok")}`);
    expect(new URLSearchParams(buildTwilioRequest({ ...cfg, messagingServiceSid: null }, "+2348031234567", "x").body).get("From")).toBe("TES");
  });
  it("keeps the text short, on one line, and keeps the link whole", () => {
    const t = smsText("Payment settled", "Line one\nline two " + "y".repeat(600), "https://app.example/buyer/wallet");
    expect(t.startsWith("TES: Payment settled.")).toBe(true); expect(t).not.toContain("\n"); expect(t.length).toBeLessThanOrEqual(300); expect(t.endsWith("https://app.example/buyer/wallet")).toBe(true);
  });
  it("retries only rate limits and outages", () => {
    expect(classifyTwilio(429).permanent).toBe(false); expect(classifyTwilio(500).permanent).toBe(false);
    expect(classifyTwilio(400).permanent).toBe(true); expect(classifyTwilio(401).permanent).toBe(true);
  });
});

describe("alert email", () => {
  it("escapes anything a person wrote and keeps the subject to one line", () => {
    const m = notificationEmail({ title: "New <b>request</b>\nnearby", body: `Cement "50 bags" & more`, link: "https://app.example/seller/orders?tab=nearby" });
    expect(m.subject).not.toContain("\n");
    expect(m.html).not.toContain("<b>request</b>"); expect(m.html).toContain("&lt;b&gt;request&lt;/b&gt;"); expect(m.html).toContain("&amp; more");
    expect(m.text).toContain("Open in TES: https://app.example/seller/orders?tab=nearby");
  });
});

describe("the migration queues each channel only when it can be delivered", () => {
  it("checks a device, a verified phone, a verified email", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync(new URL("../../supabase/migrations/20261104110100_push_sms_email_delivery.sql", import.meta.url), "utf8");
    expect(sql).toContain("from push_subscriptions s where s.user_id = new.user_id");
    expect(sql).toContain("u.phone_confirmed_at is not null");
    expect(sql).toContain("u.email_confirmed_at is not null");
    expect(sql).toContain("revoke insert, update, delete on push_subscriptions from authenticated");
  });
});
