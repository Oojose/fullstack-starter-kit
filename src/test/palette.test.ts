import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/** Reads the real design tokens from styles.css and checks WCAG contrast in both themes, so a colour change that breaks readability fails here, not in front of a user. */
const css = readFileSync("src/styles.css", "utf8");
const root = readFileSync("src/routes/__root.tsx", "utf8");
const vars = (block: string) => Object.fromEntries([...block.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
const light = vars(css.slice(css.indexOf("@theme {"), css.indexOf("}", css.indexOf("@theme {"))));
const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
const darkBlock = css.slice(darkStart, css.indexOf("}", css.indexOf(":root {", darkStart)));
const dark = { ...light, ...vars(darkBlock) };

const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

const pairs: [string, string, number][] = [
  ["primary-foreground", "primary", 4.5], ["primary-foreground", "primary-hover", 4.5],
  ["primary", "surface", 4.5], ["primary", "canvas", 4.5], ["primary", "primary-subtle", 4.5],
  ["ink", "surface", 7], ["ink", "canvas", 7], ["ink", "primary-subtle", 7],
  ["body", "surface", 4.5], ["body", "canvas", 4.5], ["body", "primary-subtle", 4.5],
  ["success", "surface", 4.5], ["success", "success-subtle", 4.5], ["success", "canvas", 4.5],
  ["warning", "surface", 4.5], ["warning", "warning-subtle", 4.5],
  ["danger", "surface", 4.5], ["danger", "danger-subtle", 4.5], ["danger", "canvas", 4.5],
  ["navigation-foreground", "navigation", 7], ["navigation-muted", "navigation", 4.5],
  ["navigation-foreground", "navigation-active", 7], ["navigation-muted", "navigation-active", 4.5],
  ["accent-on-dark", "navigation", 4.5], ["accent-on-dark", "navigation-active", 4.5], ["accent-on-dark", "accent-on-dark-subtle", 4.5],
  ["border-strong", "surface", 3], ["border-strong", "canvas", 3],   // form-field edges (WCAG 1.4.11)
];

for (const [name, theme] of [["light", light], ["dark", dark]] as const) {
  describe(`contrast (${name})`, () => {
    for (const [fg, bg, min] of pairs) {
      it(`${fg} on ${bg} is at least ${min}:1`, () => {
        expect(theme[fg], `missing token --color-${fg}`).toBeTruthy();
        expect(theme[bg], `missing token --color-${bg}`).toBeTruthy();
        expect(ratio(theme[fg]!, theme[bg]!)).toBeGreaterThanOrEqual(min);
      });
    }
  });
}

describe("the palette keeps its meaning", () => {
  it("the brand colour is never a status colour", () => {
    for (const theme of [light, dark]) for (const s of ["success", "warning", "danger"]) expect(theme.primary).not.toBe(theme[s]);
  });
  it("the brand mark remains legible on both logo tile colours", () => {
    expect(ratio(light["mark"]!, light["ink"]!)).toBeGreaterThanOrEqual(3);            // light theme: blue mark on the dark tile
    expect(ratio(dark["mark"]!, dark["ink"]!)).toBeGreaterThanOrEqual(3);              // dark theme: blue mark on the pale tile
    expect(ratio(light["mark-on-light"]!, light["navigation-foreground"]!)).toBeGreaterThanOrEqual(3);   // on the pale tile used in navigation
  });
  it("dividers stay light and form edges stay visible", () => {
    expect(ratio(light["border"]!, light["surface"]!)).toBeLessThan(2);
    expect(light["input"]).toBeUndefined();     // the --color-input alias is a var(), resolved in CSS, and must point at the strong border
    expect(css).toMatch(/--color-input:\s*var\(--color-border-strong\)/);
  });
  it("no leftover framework-default greens in the shipped assets", () => {
    for (const f of ["public/manifest.webmanifest", "public/favicon.svg", "public/brand/symbol.svg", "src/routes/__root.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/15803d|4ade80|#0a0a0a/i);
  });
});

describe("browser chrome follows the system appearance", () => {
  it("uses the matching light and dark canvas colours", () => {
    expect(root).toContain('content: "#f5f5f7", media: "(prefers-color-scheme: light)"');
    expect(root).toContain('content: "#000000", media: "(prefers-color-scheme: dark)"');
  });
});
