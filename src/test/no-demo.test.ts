import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
}
const files = walk(root).filter((f) => !f.endsWith("no-demo.test.ts") && !f.includes(`${join(root, "lib")}/mock-`) && !f.includes("trustDemo") && !f.includes("demo-gazetteer") && !f.includes(`${join(root, "lib", "demo")}`) && !f.endsWith("RolePicker.tsx") && !f.endsWith("app-mode.ts"));
const FORBIDDEN = [/mock-db/, /mock-data/, /trustDemo/, /demo-gazetteer/, /lib\/demo\//, /\bisProductionMode\b/, /\bisDemoMode\b/, /VITE_APP_MODE/, /\bRolePicker\b/, /\bPERSONAS\b/, /\bmockDb\b/];

describe("production only: nothing may read from the demo store", () => {
  it("scans a real set of files", () => { expect(files.length > 50).toBe(true); });
  for (const re of FORBIDDEN) {
    it(`no source file mentions ${re}`, () => {
      const hits = files.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => f.replace(root, "src/"));
      expect(hits).toEqual([]);
    });
  }
});
