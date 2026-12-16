import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("onboarding is wired", () => {
  const routes = read("src/app/routes.tsx");
  it("every role has a /welcome route", () => expect((routes.match(/path="welcome" element=\{<OnboardingPage \/>\}/g) ?? []).length).toBe(4));
  it("the shell opens it for new accounts and lists it in the jump-to menu", () => {
    const shell = read("src/app/AppShell.tsx");
    expect(shell).toContain("useOnboardingAutoOpen();");
    expect(shell).toContain("Account setup");
  });
  it("the profile page links to it, so anyone can come back", () => expect(read("src/features/profile/ProfileHubPage.tsx")).toContain("/welcome"));
  it("auto-open only fires on Home, never on a deep link, and marks itself shown before navigating", () => {
    const hook = read("src/features/onboarding/useOnboarding.ts");
    expect(hook).toMatch(/pathname === `\/\$\{base\}\/home`/);
    expect(hook.indexOf("writeProgress(userId, markShown(current))")).toBeGreaterThan(-1);
    expect(hook.indexOf("writeProgress(userId, markShown(current))")).toBeLessThan(hook.indexOf("navigate(`/${base}/welcome`)"));
  });
  it("the guide changes things only through existing, server-checked actions", () => {
    const page = read("src/features/onboarding/OnboardingPage.tsx");
    for (const call of ["addRole(", "enablePush", "channelsRepository.connect("]) expect(page).toContain(call);
    expect(page).not.toMatch(/supabase\s*\.\s*from\(/);     // no direct table writes from the guide
  });
  it("is remembered per account, so another account on the same phone never sees it", () => {
    // Only which questions were answered is stored, nothing sensitive.
    expect(read("src/lib/onboarding.ts")).toContain("tes:onboarding:${userId}");
  });
});
