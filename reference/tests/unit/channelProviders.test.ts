import { describe, it, expect } from "vitest";
import { telegramConfig, whatsappConfig, retryDelayMs, MAX_ATTEMPTS, telegramText, templateParam, whatsappRecipient, whatsappBody, classifyTelegram, classifyWhatsApp } from "../../supabase/functions/_shared/channelProviders";
const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });
describe("channel providers", () => {
  it("are off unless fully configured", () => {
    expect(telegramConfig(env({}))).toBeNull(); expect(telegramConfig(env({ TELEGRAM_BOT_TOKEN: "t" }))).toEqual({ token: "t" });
    expect(whatsappConfig(env({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1" }))).toBeNull();            // no template → can't send business-initiated messages
    expect(whatsappConfig(env({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_TEMPLATE_NAME: "tes_update" }))).toMatchObject({ template: "tes_update", language: "en" });
  });
  it("back-off grows and is bounded", () => {
    expect([1, 2, 3, 4, 5].map(retryDelayMs)).toEqual([60_000, 300_000, 1_800_000, 7_200_000, 21_600_000]);
    expect(retryDelayMs(0)).toBe(60_000); expect(retryDelayMs(99)).toBe(21_600_000); expect(MAX_ATTEMPTS).toBe(5);
  });
  it("formats plain text; WhatsApp variables are cleaned and limited", () => {
    expect(telegramText("Funds released", "Yams — ₦50,000", "https://x.test/o/1")).toBe("Funds released\n\nYams — ₦50,000\n\nhttps://x.test/o/1");
    expect(telegramText("t", "x".repeat(5000)).length).toBeLessThanOrEqual(4000);
    expect(templateParam("line1\nline2\t  end", 50)).toBe("line1 line2 end"); expect(templateParam("   ", 10)).toBe("-"); expect(templateParam("abcdefghij", 5)).toBe("abcd…");
  });
  it("normalizes recipients and builds the template body", () => {
    expect(whatsappRecipient("0803 123 4567")).toBe("2348031234567"); expect(whatsappRecipient("+234 803 123 4567")).toBe("2348031234567");
    expect(whatsappRecipient("12345")).toBeNull(); expect(whatsappRecipient(null)).toBeNull();
    const cfg = whatsappConfig(env({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_TEMPLATE_NAME: "tes_update" }))!;
    const b = whatsappBody(cfg, "2348031234567", "Title", "Body\nline2");
    expect(b).toMatchObject({ messaging_product: "whatsapp", to: "2348031234567", type: "template" });
    expect(b.template.components[0]!.parameters.map((p) => p.text)).toEqual(["Title", "Body line2"]);
  });
  it("classifies failures: blocked/invalid are final, rate limits and outages are retried", () => {
    expect(classifyTelegram(403, "Forbidden: bot was blocked by the user")).toEqual({ permanent: true, disconnect: true });
    expect(classifyTelegram(400, "Bad Request: chat not found")).toEqual({ permanent: true, disconnect: true });
    expect(classifyTelegram(429, "Too Many Requests")).toEqual({ permanent: false, disconnect: false });
    expect(classifyTelegram(502, "Bad gateway")).toEqual({ permanent: false, disconnect: false });
    expect(classifyWhatsApp(400, 131026)).toEqual({ permanent: true, disconnect: true });
    expect(classifyWhatsApp(400, 132001)).toEqual({ permanent: true, disconnect: false });   // template does not exist
    expect(classifyWhatsApp(429, 130429)).toEqual({ permanent: false, disconnect: false });
    expect(classifyWhatsApp(500, null)).toEqual({ permanent: false, disconnect: false });
  });
});
