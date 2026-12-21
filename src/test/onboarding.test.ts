import { describe, it, expect } from "vitest";
import {
  EMPTY_PROGRESS, NEW_ACCOUNT_WINDOW_MS, alertChoices, finish, firstAction, markAnswered, markShown, markSkipped, outstandingSteps, parseProgress, reopen, serializeProgress, shouldAutoOpen, summaryRows,
  type Facts,
} from "../lib/onboarding";

const facts = (over: Partial<Facts> = {}): Facts => ({ roles: ["buyer"], push: "off", channelsConnected: 0, chatApps: { whatsapp: true, telegram: false }, payoutAccounts: 0, twoStepEnrolled: false, ...over });

describe("which questions are asked", () => {
  it("a new buyer is asked about other roles, alerts and two-step, but not about a bank account", () => {
    expect(outstandingSteps("buyer", facts(), EMPTY_PROGRESS)).toEqual(["roles", "alerts", "twostep"]);
  });
  it("does not ask sellers to add a bank account while provider payouts are disabled", () => {
    expect(outstandingSteps("seller", facts({ roles: ["seller"] }), EMPTY_PROGRESS)).toEqual(["roles", "alerts", "twostep"]);
  });
  it("what is already set up is not asked again (read from real data)", () => {
    const f = facts({ roles: ["seller"], push: "on", payoutAccounts: 1, twoStepEnrolled: true });
    expect(outstandingSteps("seller", f, EMPTY_PROGRESS)).toEqual(["roles"]);
  });
  it("starting to connect a chat app is not 'done', but the question is not repeated; the summary says what is missing", () => {
    const answered = markAnswered(EMPTY_PROGRESS, "alerts");
    expect(outstandingSteps("buyer", facts(), answered)).not.toContain("alerts");
    const row = summaryRows("buyer", facts(), answered).find((r) => r.step === "alerts");
    expect(row?.done).toBe(false);
    expect(row?.value).toBe("Waiting for you to finish connecting");
  });
  it("a connected chat app counts as alerts being set up", () => {
    expect(outstandingSteps("buyer", facts({ channelsConnected: 1 }), EMPTY_PROGRESS)).not.toContain("alerts");
  });
  it("the roles question goes away once answered or once all four roles are held", () => {
    expect(outstandingSteps("buyer", facts(), markAnswered(EMPTY_PROGRESS, "roles"))).not.toContain("roles");
    expect(outstandingSteps("buyer", facts({ roles: ["buyer", "seller", "agent", "sourcer"] }), EMPTY_PROGRESS)).not.toContain("roles");
  });
  it("a skipped question is not asked again until it is reopened", () => {
    const skipped = markSkipped(EMPTY_PROGRESS, "twostep");
    expect(outstandingSteps("buyer", facts(), skipped)).not.toContain("twostep");
    expect(outstandingSteps("buyer", facts(), reopen(skipped, "twostep"))).toContain("twostep");
  });
  it("alerts are not asked when nothing can be offered", () => {
    const none = { whatsapp: false, telegram: false };
    expect(alertChoices({ push: "unsupported", chatApps: none })).toEqual([]);
    expect(alertChoices({ push: "blocked", chatApps: none })).toEqual([]);
    expect(outstandingSteps("buyer", facts({ push: "unsupported", chatApps: none }), EMPTY_PROGRESS)).not.toContain("alerts");
  });
});

describe("alert choices", () => {
  it("offers this device only when it can be turned on, and chat apps only when the deployment has them", () => {
    expect(alertChoices({ push: "off", chatApps: { whatsapp: true, telegram: false } })).toEqual(["push", "whatsapp"]);
    expect(alertChoices({ push: "on", chatApps: { whatsapp: false, telegram: true } })).toEqual(["telegram"]);
  });
});

describe("summary", () => {
  it("does not show unavailable payout setup as an unfinished task", () => {
    const rows = summaryRows("seller", facts({ roles: ["seller"] }), EMPTY_PROGRESS);
    expect(rows.some((r) => r.step === "payout")).toBe(false);
    expect(rows.find((r) => r.step === "roles")?.value).toBe("Seller");
  });
  it("labels any existing payout destination without implying withdrawals are enabled", () => {
    const payout = summaryRows("seller", facts({ roles: ["seller"], payoutAccounts: 1 }), EMPTY_PROGRESS).find((r) => r.step === "payout");
    expect(payout?.value).toBe("Payout setup is not enabled in this deployment");
  });
  it("lists a transporter as Transporter, never 'agent'", () => {
    expect(summaryRows("agent", facts({ roles: ["agent", "buyer"] }), EMPTY_PROGRESS).find((r) => r.step === "roles")?.value).toBe("Transporter, Buyer");
  });
  it("does not expose payout setup as a task for any persona while the feature is disabled", () => {
    for (const role of ["buyer", "seller", "agent", "sourcer"] as const) {
      expect(outstandingSteps(role, facts({ roles: [role] }), EMPTY_PROGRESS)).not.toContain("payout");
    }
  });
});

describe("first action", () => {
  it("every role has a real destination under its own area", () => {
    expect(firstAction("buyer").href).toBe("/buyer/orders/new");
    expect(firstAction("seller").href).toBe("/seller/deals/new");
    expect(firstAction("agent").href).toBe("/transporter/deals/new");
    expect(firstAction("sourcer").href).toBe("/sourcer/nearby");
  });
  it("only states the free first deal for the seller, who is the one charged", () => {
    expect(firstAction("seller").note).toMatch(/first deal/i);
    expect(firstAction("buyer").note).not.toMatch(/first deal/i);
  });
});

describe("when the guide opens by itself", () => {
  const now = Date.UTC(2026, 10, 6);
  it("for a brand-new account with something to do", () => expect(shouldAutoOpen(now - 3_600_000, now, EMPTY_PROGRESS, 2)).toBe(true));
  it("never for an older account", () => expect(shouldAutoOpen(now - NEW_ACCOUNT_WINDOW_MS - 1, now, EMPTY_PROGRESS, 2)).toBe(false));
  it("never once finished or dismissed, or with nothing to ask", () => {
    expect(shouldAutoOpen(now - 1000, now, finish(EMPTY_PROGRESS), 2)).toBe(false);
    expect(shouldAutoOpen(now - 1000, now, EMPTY_PROGRESS, 0)).toBe(false);
  });
  it("never a second time once it has been shown", () => expect(shouldAutoOpen(now - 1000, now, markShown(EMPTY_PROGRESS), 2)).toBe(false));
  it("never when the account age is unknown or in the future", () => {
    expect(shouldAutoOpen(null, now, EMPTY_PROGRESS, 2)).toBe(false);
    expect(shouldAutoOpen(now + 60_000, now, EMPTY_PROGRESS, 2)).toBe(false);
    expect(shouldAutoOpen(Number.NaN, now, EMPTY_PROGRESS, 2)).toBe(false);
  });
});

describe("saved progress", () => {
  it("round-trips", () => {
    const p = finish(markSkipped(markAnswered(EMPTY_PROGRESS, "roles"), "twostep"));
    expect(parseProgress(serializeProgress(p))).toEqual(p);
  });
  it("treats damaged or foreign data as a fresh start", () => {
    for (const bad of [null, "", "not json", "null", "[]", '{"v":2}', '{"v":1,"answered":"x"}']) expect(parseProgress(bad).done).toBe(false);
    expect(parseProgress('{"v":1,"done":true,"answered":["roles","hack"],"skipped":[1]}')).toEqual({ v: 1, done: true, shown: false, answered: ["roles"], skipped: [] });
  });
});
