import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const signup = readFixture("../app/auth/SignUpPage.tsx");
const landing = readFixture("../features/public/LandingPage.tsx");

describe("honest provider-managed payment messaging", () => {
  it("discloses test-only payments before account creation", () => {
    expect(signup).toContain("Live payments are not available yet. Test checkout does not collect real money.");
    expect(signup.match(/<PaymentStatusNotice \/>/g)?.length).toBe(2);
  });

  it("does not promise protected payments or payouts that are not live", () => {
    expect(signup).toContain("Place orders and follow payment status.");
    expect(signup).toContain("Receive orders and track payment status.");
    expect(signup).toContain("Accept delivery work and track each job.");
    expect(signup).not.toContain("protected payment");
    expect(signup).not.toContain("get paid securely");
    expect(signup).not.toContain("earn delivery fees");
  });

  it("describes the provider as the party handling supported payments", () => {
    expect(signup).toContain("TES does not hold customer funds");
    expect(signup).toContain("the payment provider shown on an order handles any supported payment or escrow arrangement");
    expect(signup).not.toContain("TES holds funds in escrow");
    expect(signup).not.toContain("does not issue refunds");
  });

  it("uses customer-friendly payment language on the public landing page", () => {
    expect(landing).toContain("How payments work");
    expect(landing).toContain("Payment status recorded");
    expect(landing).toContain("Live payments are not available yet. Test checkout does not collect real money.");
    expect(landing).not.toContain("Understand escrow");
    expect(landing).not.toContain("Payment secured");
  });
});
