import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { normalizeNgPhone, validateDvaInput, dvaPreferredBank, dvaValidationRequired, parseIdentificationEvent, parseAssignEvent, parseDedicatedAccount, matchVirtualAccount, actionableFailure } from "../../supabase/functions/_shared/virtualAccount";
import { toVerifiedTransaction, verifyWebhookSignature, parseChargeSuccess } from "../../supabase/functions/_shared/paymentProvider";
import { processDedicatedDeposit, type DepositDeps } from "../../supabase/functions/_shared/dvaDeposit";
import { activateAccount, failAccount, type VaRecord } from "../../supabase/functions/_shared/dvaProvision";

const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });

describe("input validation", () => {
  const good = { consent: true, firstName: "Ada", lastName: "Okafor", phone: "0803 123 4567", bvn: "22222222222", accountNumber: "0123456789", bankCode: "058" };
  it("accepts valid input and normalises the phone number", () => {
    const r = validateDvaInput(good, true); expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.phone).toBe("+2348031234567");
  });
  it("requires express consent", () => { expect(validateDvaInput({ ...good, consent: false }, true)).toMatchObject({ ok: false, code: "consent_required" }); expect(validateDvaInput(null, true)).toMatchObject({ ok: false }); });
  it("rejects bad BVN, account number, bank, phone, name", () => {
    expect(validateDvaInput({ ...good, bvn: "123" }, true)).toMatchObject({ code: "invalid_bvn" });
    expect(validateDvaInput({ ...good, accountNumber: "12" }, true)).toMatchObject({ code: "invalid_account_number" });
    expect(validateDvaInput({ ...good, bankCode: "" }, true)).toMatchObject({ code: "invalid_bank" });
    expect(validateDvaInput({ ...good, phone: "12345" }, true)).toMatchObject({ code: "invalid_phone" });
    expect(validateDvaInput({ ...good, firstName: "<b>" }, true)).toMatchObject({ code: "invalid_name" });
  });
  it("does not ask for BVN when validation is explicitly optional, and never returns it", () => {
    const r = validateDvaInput({ consent: true, firstName: "Ada", lastName: "Okafor", phone: "08031234567", bvn: "22222222222" }, false);
    expect(r.ok).toBe(true); if (r.ok) expect(r.value.bvn).toBeUndefined();
  });
  it("phones", () => { expect(normalizeNgPhone("+2348031234567")).toBe("+2348031234567"); expect(normalizeNgPhone("2348031234567")).toBe("+2348031234567"); expect(normalizeNgPhone("0603")).toBeNull(); });
});

describe("configuration defaults", () => {
  it("uses test-bank with a test key, wema-bank with a live key, and honours an override", () => {
    expect(dvaPreferredBank("sk_test_x", env({}))).toBe("test-bank");
    expect(dvaPreferredBank("sk_live_x", env({}))).toBe("wema-bank");
    expect(dvaPreferredBank("sk_live_x", env({ PAYSTACK_DVA_PREFERRED_BANK: "titan-paystack" }))).toBe("titan-paystack");
  });
  it("requires customer validation unless explicitly optional", () => { expect(dvaValidationRequired(env({}))).toBe(true); expect(dvaValidationRequired(env({ PAYSTACK_DVA_VALIDATION: "optional" }))).toBe(false); });
});

describe("webhook signature (HMAC-SHA512 over the raw body)", () => {
  const body = JSON.stringify({ event: "charge.success", data: { id: 1 } }), key = "sk_test_secret";
  const sig = createHmac("sha512", key).update(body).digest("hex");
  it("accepts a genuine signature", async () => { expect(await verifyWebhookSignature(body, sig, key)).toBe(true); });
  it("rejects a wrong, missing or body-altered signature", async () => {
    expect(await verifyWebhookSignature(body, "00" + sig.slice(2), key)).toBe(false);
    expect(await verifyWebhookSignature(body, null, key)).toBe(false);
    expect(await verifyWebhookSignature(body + " ", sig, key)).toBe(false);
    expect(await verifyWebhookSignature(body, sig, "sk_test_other")).toBe(false);
  });
});

describe("Paystack payload parsing (shapes from Paystack's documentation)", () => {
  it("identification events", () => {
    expect(parseIdentificationEvent({ event: "customeridentification.failed", data: { customer_id: 1, customer_code: "CUS_x", email: "a@b.c", identification: { bvn: "123*****456" }, reason: "Account number or BVN is incorrect" } })).toMatchObject({ outcome: "failed", customerCode: "CUS_x", reason: "Account number or BVN is incorrect" });
    expect(parseIdentificationEvent({ event: "customeridentification.success", data: { customer_code: "CUS_y" } })).toMatchObject({ outcome: "success", customerCode: "CUS_y" });
    expect(parseIdentificationEvent({ event: "customeridentification.success", data: {} })).toBeNull();
    expect(parseIdentificationEvent({ event: "charge.success", data: { customer_code: "CUS_z" } })).toBeNull();
  });
  it("assign events (customer code read defensively; details are re-fetched from Paystack by the handler)", () => {
    const ok = parseAssignEvent({ event: "dedicatedaccount.assign.success", data: { customer: { customer_code: "CUS_a" }, dedicated_account: { account_number: "9930000737", account_name: "TES / ADA OKAFOR", bank: { name: "Test Bank", slug: "test-bank" }, currency: "NGN", active: true, id: 253 } } });
    expect(ok).toMatchObject({ outcome: "success", customerCode: "CUS_a", account: { accountNumber: "9930000737", bankName: "Test Bank", currency: "NGN" } });
    expect(parseAssignEvent({ event: "dedicatedaccount.assign.failed", data: { customer: { customer_code: "CUS_a" }, dedicated_account: null } })).toMatchObject({ outcome: "failed", account: null });
    expect(parseAssignEvent({ event: "dedicatedaccount.assign.success", data: { customer: {} } })).toBeNull();
  });
  it("a dedicated account with no number is not an account", () => { expect(parseDedicatedAccount({ bank: { name: "x" } })).toBeNull(); expect(parseDedicatedAccount(null)).toBeNull(); });
  it("verified transaction exposes the receiver account from the authorization object", () => {
    const tx = toVerifiedTransaction({ status: "success", amount: 500000, currency: "ngn", reference: "R1", channel: "dedicated_nuban", customer: { customer_code: "CUS_a" }, authorization: { channel: "dedicated_nuban", sender_name: "RANDALL AKANBI", receiver_bank_account_number: "9930000902" } });
    expect(tx).toMatchObject({ amountMinor: 500000, currency: "NGN", channel: "dedicated_nuban", receiverAccount: "9930000902", customerCode: "CUS_a", senderName: "RANDALL AKANBI" });
  });
  it("a charge.success must be successful, with integer kobo", () => {
    expect(parseChargeSuccess({ event: "charge.success", data: { status: "success", reference: "R", amount: 1000, currency: "NGN", id: 5 } })).toMatchObject({ amountMinor: 1000 });
    expect(parseChargeSuccess({ event: "charge.success", data: { status: "success", reference: "R", amount: 10.5, currency: "NGN" } })).toBeNull();
    expect(parseChargeSuccess({ event: "charge.success", data: { status: "failed", reference: "R", amount: 1000, currency: "NGN" } })).toBeNull();
  });
  it("failure text is actionable", () => { expect(actionableFailure("Account number or BVN is incorrect")).toMatch(/try again/i); expect(actionableFailure(null)).toMatch(/try again/i); });
});

const VA = { id: "va1", user_id: "u1", currency: "NGN", account_number: "9930000902", provider_customer_code: "CUS_a", status: "active" };
const TX = { status: "success", amountMinor: 500000, currency: "NGN", channel: "dedicated_nuban", receiverAccount: "9930000902", customerCode: "CUS_a", senderName: "ADA", reference: "R1" };
function deps(over: Partial<{ tx: object; va: object | null; recordOutcome: string }> = {}) {
  const calls = { verify: 0, record: [] as unknown[] };
  const d: DepositDeps = {
    verify: async () => { calls.verify++; return { ...TX, ...(over.tx ?? {}) }; },
    findAccount: async () => (over.va === undefined ? VA : over.va) as never,
    record: async (a) => { calls.record.push(a); return over.recordOutcome ?? "credited"; },
  };
  return { d, calls };
}
describe("processDedicatedDeposit — what may credit a wallet", () => {
  it("credits the owner of the receiving account with the VERIFIED amount, once, after verifying with the provider", async () => {
    const { d, calls } = deps(); expect(await processDedicatedDeposit(d, { reference: "R1", amountMinor: 500000, currency: "NGN" })).toBe("credited");
    expect(calls.verify).toBe(1); expect(calls.record).toEqual([{ reference: "R1", userId: "u1", amountMinor: 500000, currency: "NGN", payer: "ADA" }]);
  });
  it("a duplicate event is handed to deposit_record, which answers duplicate_ignored (no second credit)", async () => {
    expect(await processDedicatedDeposit(deps({ recordOutcome: "duplicate_ignored" }).d, { reference: "R1" })).toBe("duplicate_ignored");
  });
  it("review holds from deposit_record are passed through, not bypassed", async () => { expect(await processDedicatedDeposit(deps({ recordOutcome: "held" }).d, { reference: "R1" })).toBe("held"); });
  it("refuses when the provider does not confirm success", async () => { const { d, calls } = deps({ tx: { status: "failed" } }); expect(await processDedicatedDeposit(d, { reference: "R1" })).toBe("verify_failed"); expect(calls.record).toHaveLength(0); });
  it("refuses a mismatched amount or currency against what the webhook claimed", async () => {
    const a = deps({ tx: { amountMinor: 100 } }); expect(await processDedicatedDeposit(a.d, { reference: "R1", amountMinor: 500000, currency: "NGN" })).toBe("amount_or_currency_mismatch"); expect(a.calls.record).toHaveLength(0);
    const b = deps({ tx: { currency: "USD" } }); expect(await processDedicatedDeposit(b.d, { reference: "R1", amountMinor: 500000, currency: "NGN" })).toBe("amount_or_currency_mismatch");
  });
  it("refuses an unknown or inactive receiving account", async () => {
    const a = deps({ va: null }); expect(await processDedicatedDeposit(a.d, { reference: "R1" })).toBe("unknown_virtual_account"); expect(a.calls.record).toHaveLength(0);
    expect(await processDedicatedDeposit(deps({ va: { ...VA, status: "requested" } }).d, { reference: "R1" })).toBe("unknown_virtual_account");
    expect(await processDedicatedDeposit(deps({ tx: { receiverAccount: null } }).d, { reference: "R1" })).toBe("unknown_virtual_account");
  });
  it("refuses when the Paystack customer does not match the account's owner", async () => { const a = deps({ tx: { customerCode: "CUS_other" } }); expect(await processDedicatedDeposit(a.d, { reference: "R1" })).toBe("customer_mismatch"); expect(a.calls.record).toHaveLength(0); });
  it("refuses a currency different from the account's", async () => { expect(await processDedicatedDeposit(deps({ tx: { currency: "GHS" } }).d, { reference: "R1" })).toBe("currency_mismatch"); });
  it("refuses transfers that are not virtual-account transfers", async () => { expect(await processDedicatedDeposit(deps({ tx: { channel: "card" } }).d, { reference: "R1" })).toBe("not_a_virtual_account_transfer"); });
});

/** Minimal chainable stand-in for the supabase client: records updates, and answers .select() with the configured rows. */
function fakeDb(opts: { updateRows?: unknown[]; updateError?: boolean } = {}) {
  const log: { table: string; op: string; values?: unknown }[] = [];
  const chain = (table: string, op: string, values?: unknown) => {
    const c: Record<string, unknown> = {};
    const self = () => c;
    for (const m of ["eq", "neq", "in"]) c[m] = self;
    c.select = () => Promise.resolve({ data: opts.updateRows ?? [{ id: "x" }], error: opts.updateError ? { message: "duplicate key" } : null });
    c.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
    log.push({ table, op, values }); return c;
  };
  return { log, from: (t: string) => ({ update: (v: unknown) => chain(t, "update", v), insert: (v: unknown) => chain(t, "insert", v) }) };
}
const ROW = (status: string): VaRecord => ({ id: "va1", user_id: "u1", currency: "NGN", status, provider_customer_code: "CUS_a", validation_status: "passed", account_number: null });
const ACCT = { accountNumber: "9930000737", accountName: "TES / ADA", bankName: "Test Bank", bankSlug: "test-bank", currency: "NGN", active: true, id: "253" };
describe("account state only moves forward", () => {
  it("activates a requested account and notifies the owner", async () => { const db = fakeDb(); expect(await activateAccount(db, ROW("requested"), ACCT)).toBe("activated"); expect(db.log.some((l) => l.table === "notifications")).toBe(true); });
  it("never touches an already-active account (a replayed event is a no-op)", async () => { const db = fakeDb(); expect(await activateAccount(db, ROW("active"), ACCT)).toBe("already_active"); expect(db.log).toHaveLength(0); });
  it("reports a unique-index conflict instead of overwriting", async () => { const db = fakeDb({ updateError: true }); expect(await activateAccount(db, ROW("requested"), ACCT)).toBe("conflict"); });
  it("refuses an account in the wrong currency", async () => { expect(await activateAccount(fakeDb(), ROW("requested"), { ...ACCT, currency: "GHS" })).toBe("currency_mismatch"); });
  it("a failure event only affects a requested row (the update is conditioned on status)", async () => { const db = fakeDb({ updateRows: [] }); expect(await failAccount(db, ROW("active"), "late failure")).toBe(false); expect(db.log.some((l) => l.table === "notifications")).toBe(false); });
});
