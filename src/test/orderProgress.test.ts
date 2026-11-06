import { describe, it, expect } from "vitest";
import { orderProgress } from "../lib/orderProgress";
import type { OrderStatus } from "../types/domain";

const at = (status: OrderStatus, accepted = false, v: "buyer" | "seller" | "agent" = "buyer") => orderProgress({ status, termsAcceptedAt: accepted ? "2026-11-05T09:00:00Z" : null }, v);
const current = (p: ReturnType<typeof at>) => p.steps.find((s) => s.state === "current")?.key;

describe("order progress", () => {
  it("walks the happy path one step at a time", () => {
    const seen: (string | undefined)[] = [];
    for (const [status, accepted] of [["SUBMITTED", false], ["SUBMITTED", true], ["APPROVED", true], ["FUNDED", true], ["IN_FULFILLMENT", true], ["SHIPPED", true], ["DELIVERED_PENDING_REVIEW", true]] as const) seen.push(current(at(status, accepted)));
    expect(seen).toEqual(["accepted", "paid", "paid", "preparing", "preparing", "on_the_way", "delivered"]);
  });
  it("marks everything before the current step done and everything after it upcoming", () => {
    const p = at("SHIPPED", true);
    expect(p.steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "current", "upcoming", "upcoming"]);
  });
  it("is all done once paid out, in any of the three finished states", () => {
    for (const s of ["SETTLED", "CLOSED", "RESOLVED"] as const) expect(at(s, true).steps.every((x) => x.state === "done")).toBe(true);
  });
  it("shows a banner, not steps, when an order left the happy path", () => {
    for (const s of ["DISPUTED", "REJECTED", "CANCELLED", "REFUNDED"] as const) { const p = at(s); expect(p.steps).toEqual([]); expect(p.offTrack?.label).toBeTruthy(); }
    expect(at("DISPUTED").offTrack?.danger).toBe(true);
    expect(at("CANCELLED").offTrack?.danger).toBe(false);
  });
  it("tells each person what is theirs to do", () => {
    expect(at("SUBMITTED", false, "seller").hint).toContain("Accept this order");
    expect(at("SUBMITTED", false, "buyer").hint).toContain("Waiting for the seller");
    expect(at("DELIVERED_PENDING_REVIEW", true, "buyer").hint).toContain("confirm");
    expect(at("DELIVERED_PENDING_REVIEW", true, "seller").hint).toContain("Waiting for the buyer");
  });
  it("covers every order status", () => {
    const all: OrderStatus[] = ["DRAFT", "SUBMITTED", "APPROVED", "FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK", "DELIVERED_PENDING_REVIEW", "DISPUTED", "SETTLED", "CLOSED", "REJECTED", "CANCELLED", "REFUNDED", "RESOLVED"];
    for (const s of all) { const p = at(s, true); expect(p.offTrack !== null || p.steps.length === 7).toBe(true); }
  });
});
