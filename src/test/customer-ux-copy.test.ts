import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const sourcing = readFixture("../features/sourcing/pages.tsx");
const seller = readFixture("../features/seller/HomePage.tsx");
const settings = readFixture("../features/settings/pages.tsx");
const account = readFixture("../features/settings/AccountSections.tsx");

describe("customer workspace copy and actions", () => {
  it("shows one sourcing request action when the list is empty", () => {
    expect(sourcing).toContain("(waiting.length > 0 || rest.length > 0)");
    expect(sourcing).toContain('actionLabel={isSourcer || isTransporter ? undefined : "Request a Sourcer"}');
    expect(sourcing).toContain('onAction={isSourcer || isTransporter ? undefined : () => navigate(');
  });

  it("uses one truthful action for a seller request", () => {
    expect(seller).toContain(">Review request</Link>");
    expect(seller).not.toContain("Review or decline");
    expect(seller).not.toContain("Review and accept");
  });

  it("keeps deployment and back-office implementation language out of customer settings", () => {
    expect(settings).toContain("Not available yet.");
    expect(settings).not.toContain("Not enabled on this deployment.");
    expect(account).not.toContain("Admin access also requires a verified second step.");
  });
});
