import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const onboarding = readFixture("../features/onboarding/OnboardingPage.tsx");

describe("onboarding provider and account-security copy", () => {
  it("attributes payout destination verification to the payment provider", () => {
    expect(onboarding).toContain("Payout setup is not enabled on this deployment yet.");
    expect(onboarding).not.toContain("Add a bank account");
    expect(onboarding).not.toContain("TES checks it before your first withdrawal.");
  });

  it("describes two-step sign-in as account and sensitive-action protection", () => {
    expect(onboarding).toContain("helps protect your account and sensitive actions if your password is exposed.");
    expect(onboarding).not.toContain("protects your money even if your password leaks.");
  });
});
