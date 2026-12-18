import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const account = readFixture("../features/settings/AccountSections.tsx");
const settings = readFixture("../features/settings/pages.tsx");

describe("settings loading and failure states", () => {
  it("profile settings distinguish loading from a failed request and offer retry", () => {
    expect(account).toContain("if (isLoading) return <Card className=\"space-y-3\">");
    expect(account).toContain("Your profile settings couldn’t load.");
    expect(account).toContain("onRetry={() => void refetch()}");
  });

  it("privacy requests never present a failed request as an empty history", () => {
    expect(account).toContain("Your privacy requests couldn’t load.");
    expect(account).toContain("disabled={isLoading || isError || open(\"data_export\")}");
    expect(account).toContain("disabled={isLoading || isError || open(\"account_deletion\")}");
  });

  it("channel connection state is not inferred while its query is loading or failed", () => {
    expect(settings).toContain("Your connected channels couldn’t load.");
    expect(settings).toContain("const channels = data ?? [];");
    expect(settings).toContain("if (isError) return <ErrorState message=\"Your connected channels couldn’t load.\"");
  });

  it("seller and transporter setup sections provide retryable errors", () => {
    for (const message of [
      "Your pickup location couldn’t load.",
      "Your catalogue settings couldn’t load.",
      "Your transporter capabilities couldn’t load.",
      "Your delivery profile couldn’t load.",
    ]) {
      expect(settings).toContain(message);
    }
    expect(settings.match(/onRetry=\{\(\) => void refetch\(\)\}/g)?.length).toBeGreaterThanOrEqual(5);
  });
});
