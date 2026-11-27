import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const roleContext = readFixture("../app/RoleContext.tsx");
const appShell = readFixture("../app/AppShell.tsx");
const routes = readFixture("../app/routes.tsx");
const profileHub = readFixture("../features/profile/ProfileHubPage.tsx");
const onboarding = readFixture("../features/onboarding/OnboardingPage.tsx");

describe("session bootstrap recovery", () => {
  it("shows the signed-out app when no session exists", () => {
    expect(roleContext).toContain("const { data: sessionData, error: sessionError } = await supabase.auth.getSession()");
    expect(roleContext).toContain("if (sessionError) throw sessionError");
    expect(roleContext.indexOf("if (!sessionData.session)")).toBeLessThan(roleContext.indexOf("const { data: auth, error: authError } = await supabase.auth.getUser()"));
  });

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
