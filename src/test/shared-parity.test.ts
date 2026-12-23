import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * These rule modules are intentionally duplicated because Deno functions cannot import src/.
 * The server adapters and the intentionally separate pricing/routing implementations below are
 * not parity targets; they must never be imported by browser application code.
 */
const app = resolve(process.cwd(), "src/shared");
const fn = resolve(process.cwd(), "supabase/functions/_shared");
const SERVER_ONLY_OR_SPLIT = new Set([
  "client.ts", "cors.ts", "deliveryAssignment.ts", "geocoding.ts",
  "paymentProvider.ts", "pricingEngine.ts", "routing.ts", "securityAlerts.ts", "settleOrder.ts",
]);
const files = readdirSync(app).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !SERVER_ONLY_OR_SPLIT.has(f));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx|js|jsx)$/.test(entry.name) && !path.includes("/test/") ? [path] : [];
  });
}

describe("shared rule modules", () => {
  it("has some pure rules to check", () => { expect(files.length > 5).toBe(true); });
  for (const f of files) {
    it(`${f} exists in both places and is identical`, () => {
      expect(existsSync(join(fn, f))).toBe(true);
      expect(readFileSync(join(app, f), "utf8")).toBe(readFileSync(join(fn, f), "utf8"));
    });
  }
  it("pure browser-shared rules do not depend on Deno or remote modules", () => {
    for (const f of files) {
      const src = readFileSync(join(app, f), "utf8");
      expect(/\bDeno\./.test(src)).toBe(false);
      expect(/from\s+["']https?:\/\//.test(src)).toBe(false);
    }
  });
  it("server-only or split implementations are not imported into the browser app", () => {
    const forbidden = [...SERVER_ONLY_OR_SPLIT].map((f) => f.replace(/\.ts$/, "")).join("|");
    const importPattern = new RegExp(`(?:from|import\\s*\\()\\s*["'][^"']*shared/(?:${forbidden})(?:\\.ts)?["']`);
    for (const path of sourceFiles(resolve(process.cwd(), "src"))) {
      const source = readFileSync(path, "utf8");
      expect(source, path).not.toMatch(importPattern);
    }
  });
});
