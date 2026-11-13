import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const roleContext = readFileSync(new URL("../app/RoleContext.tsx", import.meta.url), "utf8");
const appShell = readFileSync(new URL("../app/AppShell.tsx", import.meta.url), "utf8");
const routes = readFileSync(new URL("../app/routes.tsx", import.meta.url), "utf8");
const profileHub = readFileSync(new URL("../features/profile/ProfileHubPage.tsx", import.meta.url), "utf8");
const onboarding = readFileSync(new URL("../features/onboarding/OnboardingPage.tsx", import.meta.url), "utf8");

describe("session bootstrap recovery", () => {
  it("distinguishes an Auth lookup failure from a genuinely signed-out session", () => {
    expect(roleContext).toContain("const { data: auth, error: authError } = await supabase.auth.getUser()");
    expect(roleContext).toContain("if (authError) throw authError");
    expect(roleContext).toContain("if (!auth.user)");
    expect(roleContext).not.toContain("profilesRepository.me().catch(() => null)");
  });

  it("does not silently replace a failed role lookup with an empty role list", () => {
    expect(roleContext).toContain("const held = await profilesRepository.roles()");
    expect(roleContext).not.toContain("profilesRepository.roles().catch(() => [] as Role[])");
  });

  it("exposes a retry action for account bootstrap failures", () => {
    expect(roleContext).toContain("profileError: string | null");
    expect(roleContext).toContain("retryProfile: () => Promise<void>");
    expect(appShell).toContain("if (!role && profileError)");
    expect(appShell).toContain("onRetry={() => void retryProfile()}");
    expect(routes).toContain("if (!role && profileError)");
  });

  it("scopes shared profile caches to the signed-in account", () => {
    expect(appShell).toContain('queryKey: ["me", userId]');
    expect(profileHub).toContain('queryKey: ["me", userId]');
    expect(onboarding).toContain('queryKey: ["me", userId]');
  });

  it("redirects to sign-in only after Auth confirms there is no session", () => {
    expect(appShell.indexOf("if (!role && profileError)")).toBeLessThan(appShell.indexOf("if (!role) return <Navigate"));
  });
});
