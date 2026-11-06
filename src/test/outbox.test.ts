import { describe, it, expect } from "vitest";
import { backoffMs, shouldQueue, dueItems, isExpired, retried, OUTBOX_TTL_MS, MAX_ATTEMPTS, type OutboxItem } from "../lib/outboxRules";
import { sendOrQueue, flushOutbox, readOutbox, discard, pendingFor, clearOutbox, type Senders } from "../lib/outbox";

class MemStore { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } removeItem(k: string) { this.m.delete(k); } }
const net = Object.assign(new Error("fetch failed"), { kind: "network" });
const refused = Object.assign(new Error("You're not part of this conversation."), { kind: "business" });
const T0 = 1_000_000;
const item = (o: Partial<OutboxItem> = {}): OutboxItem => ({ id: "i" + Math.random(), userId: "u", kind: "order-message", target: "c1", body: "hi", createdAt: T0, attempts: 0, nextAt: T0, ...o });

describe("rules", () => {
  it("backs off 5s, 10s, 20s … capped at 5 minutes", () => { expect([0, 1, 2].map(backoffMs)).toEqual([5000, 10000, 20000]); expect(backoffMs(20)).toBe(300000); });
  it("queues when offline or on a network failure, never on a refusal", () => {
    expect(shouldQueue(refused, false)).toBe(true); expect(shouldQueue(net, true)).toBe(true); expect(shouldQueue(refused, true)).toBe(false); expect(shouldQueue(undefined, true)).toBe(false);
  });
  it("expires after a day", () => { expect(isExpired(item(), T0 + OUTBOX_TTL_MS)).toBe(false); expect(isExpired(item(), T0 + OUTBOX_TTL_MS + 1)).toBe(true); });
  it("tries only the oldest message in each conversation, so order is kept", () => {
    const a = item({ id: "a", createdAt: 1 }), b = item({ id: "b", createdAt: 2 }), c = item({ id: "c", createdAt: 3, target: "c2" });
    expect(dueItems([b, c, a], T0).map((i) => i.id)).toEqual(["a", "c"]);
  });
  it("waits for nextAt", () => expect(dueItems([item({ nextAt: T0 + 1 })], T0)).toEqual([]));
  it("retried counts up and delays", () => { const r = retried(item({ attempts: 1 }), T0); expect(r.attempts).toBe(2); expect(r.nextAt).toBe(T0 + 10000); });
});

describe("sendOrQueue", () => {
  const input = { userId: "u", kind: "order-message" as const, target: "c1", body: "hello" };
  it("sends straight away when online", async () => {
    const s = new MemStore(); const keys: string[] = [];
    expect(await sendOrQueue(s, true, input, async (_t, _b, k) => { keys.push(k); })).toBe("sent");
    expect(readOutbox(s, "u")).toEqual([]); expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("queues with no signal", async () => {
    const s = new MemStore(); let called = false;
    expect(await sendOrQueue(s, false, input, async () => { called = true; })).toBe("queued");
    expect(called).toBe(false); expect(pendingFor(s, "u", "order-message", "c1")).toHaveLength(1);
  });
  it("queues when the network fails mid-send, and keeps the same key for the retry", async () => {
    const s = new MemStore(); let firstKey = "";
    await sendOrQueue(s, true, input, async (_t, _b, k) => { firstKey = k; throw net; });
    expect(readOutbox(s, "u")[0]!.id).toBe(firstKey);
  });
  it("does not queue a real refusal", async () => {
    const s = new MemStore();
    const message = await sendOrQueue(s, true, input, async () => { throw refused; }).then(() => "no error", (e: Error) => e.message);
    expect(message).toContain("not part");
    expect(readOutbox(s, "u")).toEqual([]);
  });
  it("tells the person when the device cannot hold it", async () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} };
    const message = await sendOrQueue(full, false, input, async () => {}).then(() => "no error", (e: Error) => e.message);
    expect(message).toContain("can't hold");
  });
});

describe("flushOutbox", () => {
  const seed = (s: MemStore, items: OutboxItem[]) => s.setItem("tes:outbox:u", JSON.stringify(items));
  const senders = (fn: Senders["order-message"]): Senders => ({ "order-message": fn, "sourcing-message": fn });
  it("sends what is due and removes it", async () => {
    const s = new MemStore(); seed(s, [item({ id: "a" })]); const sent: string[] = [];
    const r = await flushOutbox(s, "u", senders(async (_t, _b, k) => { sent.push(k); }), true, T0);
    expect(sent).toEqual(["a"]); expect(r.sent).toHaveLength(1); expect(readOutbox(s, "u")).toEqual([]);
  });
  it("does nothing offline", async () => {
    const s = new MemStore(); seed(s, [item()]); const r = await flushOutbox(s, "u", senders(async () => { throw new Error("no"); }), false, T0);
    expect(r).toEqual({ sent: [], dropped: [] }); expect(readOutbox(s, "u")).toHaveLength(1);
  });
  it("keeps a message and backs off when the network is still down", async () => {
    const s = new MemStore(); seed(s, [item({ id: "a" })]);
    await flushOutbox(s, "u", senders(async () => { throw net; }), true, T0);
    const [left] = readOutbox(s, "u");
    expect([left!.attempts, left!.nextAt]).toEqual([1, T0 + 5000]);
  });
  it("drops and reports a message the server refuses", async () => {
    const s = new MemStore(); seed(s, [item({ id: "a" })]);
    const r = await flushOutbox(s, "u", senders(async () => { throw refused; }), true, T0);
    expect(r.dropped[0]!.reason).toContain("not part"); expect(readOutbox(s, "u")).toEqual([]);
  });
  it("gives up after the maximum number of tries", async () => {
    const s = new MemStore(); seed(s, [item({ id: "a", attempts: MAX_ATTEMPTS - 1 })]);
    const r = await flushOutbox(s, "u", senders(async () => { throw net; }), true, T0);
    expect(r.dropped[0]!.reason).toContain("several tries");
  });
  it("drops messages older than a day", async () => {
    const s = new MemStore(); seed(s, [item({ id: "old", createdAt: T0 - OUTBOX_TTL_MS - 1 })]);
    const r = await flushOutbox(s, "u", senders(async () => {}), true, T0);
    expect(r.dropped[0]!.reason).toContain("within a day");
  });
  it("one failed message does not hold up another conversation", async () => {
    const s = new MemStore(); seed(s, [item({ id: "a", target: "c1", createdAt: 1 }), item({ id: "b", target: "c2", createdAt: 2 })]); const sent: string[] = [];
    await flushOutbox(s, "u", senders(async (t, _b, k) => { if (t === "c1") throw net; sent.push(k); }), true, T0);
    expect(sent).toEqual(["b"]); expect(readOutbox(s, "u").map((i) => i.id)).toEqual(["a"]);
  });
});

describe("housekeeping", () => {
  it("discard removes one item; clear removes the account's queue", () => {
    const s = new MemStore(); s.setItem("tes:outbox:u", JSON.stringify([item({ id: "a" }), item({ id: "b" })]));
    discard(s, "u", "a"); expect(readOutbox(s, "u").map((i) => i.id)).toEqual(["b"]);
    clearOutbox(s, "u"); expect(readOutbox(s, "u")).toEqual([]);
  });
  it("ignores a corrupt queue", () => { const s = new MemStore(); s.setItem("tes:outbox:u", "{not json"); expect(readOutbox(s, "u")).toEqual([]); });
});

import { readFileSync } from "node:fs";
describe("wiring", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("both chats send through the queue and show waiting messages", () => {
    for (const f of ["src/features/communication/CommunicationTimeline.tsx", "src/features/sourcing/Collaboration.tsx"]) {
      const s = read(f); expect(s).toContain("useQueuedSend("); expect(s).toContain("Waiting to send");
    }
  });
  it("the shell flushes the queue and sign-out clears it", () => {
    expect(read("src/app/AppShell.tsx")).toContain("useOutboxFlusher()");
    expect(read("src/app/RoleContext.tsx")).toContain("clearOutbox(window.localStorage, leaving)");
  });
  it("both message functions are idempotent, so a retry cannot post twice", () => {
    for (const f of ["process-channel-message", "send-sourcing-message"]) expect(read(`supabase/functions/${f}/index.ts`)).toContain(`idempotent("${f}"`);
  });
  it("a dropped connection is tagged as a network failure", () => expect(read("src/lib/repositories/invoke.ts")).toContain('"FunctionsFetchError" ? "network"'));
  it("money-moving calls are never queued", () => {
    const hook = read("src/lib/useOutbox.ts");
    for (const bad of ["withdraw", "deposit", "createOrder", "requestWithdrawal"]) expect(hook).not.toContain(bad);
  });
});
