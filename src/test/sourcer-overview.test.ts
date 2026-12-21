import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("Sourcer mobile overview", () => {
  it("uses a consistent compact metric-card layout for all three overview figures", () => {
    const source = readFileSync("src/features/sourcing/pages.tsx", "utf8");
    expect(source.match(/className="h-full min-w-0 p-3 sm:p-\[18px\]"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(source).toContain("Offered to you");
    expect(source).toContain("In progress");
    expect(source).toContain("Completed");
  });
});
