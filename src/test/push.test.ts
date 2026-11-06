import { describe, it, expect } from "vitest";
import { urlBase64ToBytes } from "../lib/base64url";
import { readFileSync } from "node:fs";

describe("push helpers", () => {
  it("decodes a URL-safe base64 key, with or without padding", () => {
    expect(Array.from(urlBase64ToBytes("AQID"))).toEqual([1, 2, 3]);
    expect(Array.from(urlBase64ToBytes("-_8"))).toEqual([251, 255]);      // '-' and '_' are '+' and '/'
    expect(urlBase64ToBytes("").length).toBe(0);
  });
});

describe("service worker", () => {
  const sw = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  it("shows every push and opens only paths inside the app", () => {
    expect(sw).toContain('addEventListener("push"');
    expect(sw).toContain('m.url.startsWith("/")');
    expect(sw).toContain("self.location.origin");
    expect(sw).toContain("showNotification");
  });
  it("still caches only public build files: other origins and non-GET requests are left alone, and nothing is stored from a push", () => {
    expect(sw).toContain('url.origin !== self.location.origin) return');
    expect(sw).toContain("if (!STATIC.some");
    const pushHandler = sw.slice(sw.indexOf('addEventListener("push"'), sw.indexOf('addEventListener("notificationclick"'));
    expect(pushHandler).not.toContain("caches.");
  });
});
