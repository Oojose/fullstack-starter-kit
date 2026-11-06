import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Pure rule modules are used by BOTH the web app (src/shared) and the Edge Functions (supabase/functions/_shared), and Deno cannot import from src/, so each lives
 * in two places. They must stay byte-identical. Server-only modules (database clients, payment provider, anything using Deno or the network) live ONLY under
 * supabase/functions/_shared — a stale copy in src/ is a hazard (an out-of-date payment client or CORS file once drifted there unnoticed).
 */
const app = new URL("../shared/", import.meta.url).pathname;
const fn = new URL("../../supabase/functions/_shared/", import.meta.url).pathname;
const files = readdirSync(app).filter((f) => f.endsWith(".ts"));

describe("shared rule modules", () => {
  it("has some to check", () => { expect(files.length > 5).toBe(true); });
  for (const f of files) {
    it(`${f} exists in both places and is identical`, () => {
      expect(existsSync(join(fn, f))).toBe(true);
      expect(readFileSync(join(app, f), "utf8")).toBe(readFileSync(join(fn, f), "utf8"));
    });
  }
  it("no module under src/ talks to Deno or fetches code from a URL (those belong in the Edge Functions only)", () => {
    for (const f of files) {
      const src = readFileSync(join(app, f), "utf8");
      expect(/\bDeno\./.test(src)).toBe(false);
      expect(/from\s+["']https?:\/\//.test(src)).toBe(false);
    }
  });
});
