import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { handleWebhook } from "../../supabase/functions/_shared/escrowpayWebhook";

const secret = "whsec_test_only";
const event = { id: "WHEV_TEST_1", type: "transaction.funded", object: "transaction", object_id: "TXN_TEST_1", data: {} };
const raw = JSON.stringify(event);
const timestamp = 1_800_000_000;
const signature = (body = raw, t = timestamp, key = secret) =>
  `t=${t},v1=${createHmac("sha256", key).update(String(t) + "." + body).digest("hex")}`;

function deps(overrides: Partial<{ secrets: string[]; nowSeconds: number; result: "stored" | "duplicate"; fail: boolean }> = {}) {
  const rows: unknown[] = [];
  return {
    rows,
    deps: {
      secrets: overrides.secrets ?? [secret],
      nowSeconds: () => overrides.nowSeconds ?? timestamp,
      record: async (row: unknown) => {
        if (overrides.fail) throw new Error("database unavailable");
        rows.push(row);
        return overrides.result ?? "stored";
      },
    },
  };
}
const request = (body = raw, sig = signature(), eventId = event.id) => new Request("https://example.test/webhook", {
  method: "POST", headers: { "Content-Type": "application/json", "EscrowPay-Signature": sig, "EscrowPay-Event-Id": eventId }, body,
});

describe("EscrowPay webhook inbox", () => {
  it("stores only a signature-verified event and extracts its transaction id", async () => {
    const d = deps();
    const response = await handleWebhook(request(), d.deps);
    expect(response.status).toBe(200);
    expect(d.rows).toHaveLength(1);
    expect(d.rows[0]).toMatchObject({ provider_name: "escrowpay", provider_event_id: event.id, event_type: event.type, provider_transaction_id: "TXN_TEST_1", processing_status: "received" });
  });

  it("accepts current or previous signing secret during rotation", async () => {
    const d = deps({ secrets: ["new-secret", secret] });
    expect((await handleWebhook(request(raw, signature(raw, timestamp, secret)), d.deps)).status).toBe(200);
  });

  it("rejects bad signatures, stale timestamps, and event-id header mismatches", async () => {
    const d = deps();
    expect((await handleWebhook(request(raw, signature(raw, timestamp, "wrong")), d.deps)).status).toBe(401);
    expect((await handleWebhook(request(raw, signature(raw, timestamp - 301)), d.deps)).status).toBe(401);
    expect((await handleWebhook(request(raw, signature(), "WHEV_OTHER"), d.deps)).status).toBe(400);
    expect(d.rows).toHaveLength(0);
  });

  it("returns success for a provider retry already deduplicated by the database", async () => {
    const d = deps({ result: "duplicate" });
    expect((await handleWebhook(request(), d.deps)).status).toBe(200);
  });

  it("asks EscrowPay to retry when inbox persistence fails", async () => {
    const d = deps({ fail: true });
    expect((await handleWebhook(request(), d.deps)).status).toBe(500);
  });

  it("does not accept requests without a configured signing secret", async () => {
    const d = deps({ secrets: [] });
    expect((await handleWebhook(request(), d.deps)).status).toBe(503);
  });
});
