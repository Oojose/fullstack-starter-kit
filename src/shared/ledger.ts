/**
 * Double-entry financial ledger — pure, append-only, integer minor units (spec §10, §47).
 *
 * Money never moves by editing a balance. Every movement is a TRANSFER = one debit entry + one credit entry
 * of the same amount sharing a transaction_ref. Balances are DERIVED by summing entries, so the ledger can
 * always be reconciled: the sum of every debit equals the sum of every credit.
 *
 * Accounts (string keys):  user_available:<id>  user_reserved:<id>  user_pending:<id>
 *                          escrow:<orderOrSourcingId>   platform_revenue   external_bank
 * external_bank is the outside world (bank/card/mobile-money rails). Cash arriving makes it go negative; that is
 * correct — it is the mirror of everything TES holds on people's behalf.
 *
 * Idempotency: a transfer whose idempotency_key already exists is a no-op that returns the original entries,
 * so a repeated settlement command can never pay anyone twice.
 */
import type { ContractAllocation } from "./allocation.ts";

export type EntryType =
  | "buyer_funding" | "escrow_reservation" | "seller_payout" | "deal_agent_commission" | "delivery_agent_fee"
  | "sourcer_service_fee" | "platform_fee" | "refund" | "adjustment" | "withdrawal" | "withdrawal_fee"
  | "withdrawal_hold" | "withdrawal_release" | "wallet_topup" | "wallet_reservation" | "reservation_release";

export type Direction = "debit" | "credit";
export type EntryStatus = "posted" | "reversed";

export interface LedgerEntry {
  id: string; transactionRef: string; account: string; userId: string | null;
  orderId: string | null; sourcingRequestId: string | null; dealId: string | null; settlementId: string | null;
  entryType: EntryType; amountMinor: number; currency: string; direction: Direction; status: EntryStatus;
  createdAt: string; metadata: Record<string, unknown>; idempotencyKey: string;
}

export const acct = {
  available: (uid: string) => `user_available:${uid}`,
  reserved: (uid: string) => `user_reserved:${uid}`,
  pending: (uid: string) => `user_pending:${uid}`,
  escrow: (ref: string) => `escrow:${ref}`,
  platform: "platform_revenue",
  bank: "external_bank",
} as const;

const MUST_STAY_NON_NEGATIVE = (a: string) => a.startsWith("user_") || a.startsWith("escrow:");
const userOf = (a: string): string | null => (a.startsWith("user_") ? a.split(":")[1] ?? null : null);

export function balanceOf(ledger: readonly LedgerEntry[], account: string, currency?: string): number {
  let b = 0;
  for (const e of ledger) {
    if (e.account !== account || e.status !== "posted" || (currency && e.currency !== currency)) continue;
    b += e.direction === "credit" ? e.amountMinor : -e.amountMinor;
  }
  return b;
}

export interface TransferInput {
  from: string; to: string; amountMinor: number; currency: string; entryType: EntryType; idempotencyKey: string;
  orderId?: string | null; sourcingRequestId?: string | null; dealId?: string | null; settlementId?: string | null;
  metadata?: Record<string, unknown>; now?: Date; newId?: () => string;
}
export interface TransferResult { entries: LedgerEntry[]; duplicate: boolean }

let seq = 0;
const defaultId = () => `led_${Date.now().toString(36)}_${(++seq).toString(36)}`;

/** Pure: returns the entries to APPEND; never mutates `ledger`. */
export function planTransfer(ledger: readonly LedgerEntry[], t: TransferInput): TransferResult {
  const dup = ledger.filter((e) => e.idempotencyKey === `${t.idempotencyKey}:d` || e.idempotencyKey === `${t.idempotencyKey}:c`);
  if (dup.length) return { entries: dup, duplicate: true };
  if (!Number.isSafeInteger(t.amountMinor) || t.amountMinor <= 0) throw new Error("Transfer amount must be a positive integer in minor units.");
  if (t.from === t.to) throw new Error("A transfer needs two different accounts.");
  if (!/^[A-Z]{3}$/.test(t.currency)) throw new Error("Currency must be an ISO 4217 code.");
  if (MUST_STAY_NON_NEGATIVE(t.from) && balanceOf(ledger, t.from, t.currency) < t.amountMinor) throw new Error(`Insufficient funds in ${(t.from.split(":")[0] ?? "account").replace("_", " ")}.`);
  const id = t.newId ?? defaultId, at = (t.now ?? new Date()).toISOString(), ref = `txn_${id()}`;
  const base = { transactionRef: ref, orderId: t.orderId ?? null, sourcingRequestId: t.sourcingRequestId ?? null, dealId: t.dealId ?? null, settlementId: t.settlementId ?? null, entryType: t.entryType, amountMinor: t.amountMinor, currency: t.currency, status: "posted" as const, createdAt: at, metadata: t.metadata ?? {} };
  return {
    duplicate: false,
    entries: [
      { ...base, id: id(), account: t.from, userId: userOf(t.from), direction: "debit", idempotencyKey: `${t.idempotencyKey}:d` },
      { ...base, id: id(), account: t.to, userId: userOf(t.to), direction: "credit", idempotencyKey: `${t.idempotencyKey}:c` },
    ],
  };
}

/** Plans a whole batch atomically against a working copy: either every transfer is possible or none is returned. */
export function planBatch(ledger: readonly LedgerEntry[], transfers: TransferInput[]): { entries: LedgerEntry[]; duplicate: boolean } {
  let working = [...ledger]; const out: LedgerEntry[] = []; let dupes = 0;
  for (const t of transfers) { const r = planTransfer(working, t); if (r.duplicate) dupes++; else { working = [...working, ...r.entries]; out.push(...r.entries); } }
  return { entries: out, duplicate: dupes === transfers.length && transfers.length > 0 };
}

export interface WalletBalances { availableMinor: number; reservedMinor: number; pendingMinor: number; withdrawableMinor: number; withdrawnMinor: number }
/** Available / Reserved / Pending / Withdrawable / Withdrawn (spec §13). Only AVAILABLE money is withdrawable. */
export function walletBalances(ledger: readonly LedgerEntry[], userId: string, currency: string): WalletBalances {
  const availableMinor = balanceOf(ledger, acct.available(userId), currency);
  const withdrawnMinor = ledger.filter((e) => e.status === "posted" && e.currency === currency && e.account === acct.pending(userId) && e.entryType === "withdrawal" && e.direction === "debit").reduce((a, e) => a + e.amountMinor, 0);
  return { availableMinor, reservedMinor: balanceOf(ledger, acct.reserved(userId), currency), pendingMinor: balanceOf(ledger, acct.pending(userId), currency), withdrawableMinor: availableMinor, withdrawnMinor };
}

/** Funds an order's escrow from an outside rail (card / bank transfer / mobile money). */
export function fundEscrowTransfers(o: { orderId: string; amountMinor: number; currency: string; rail: string; key: string }): TransferInput[] {
  return [{ from: acct.bank, to: acct.escrow(o.orderId), amountMinor: o.amountMinor, currency: o.currency, entryType: "buyer_funding", idempotencyKey: `fund:${o.key}`, orderId: o.orderId, metadata: { rail: o.rail } }];
}

export type PayeeIds = { seller?: string | null; delivery_agent?: string | null; deal_agent?: string | null; sourcer?: string | null };

/** Turns an allocation into ledger transfers out of escrow. Idempotent per settlement key. */
export function settlementTransfers(o: { escrowRef: string; allocation: ContractAllocation; payees: PayeeIds; currency: string; settlementId: string; orderId?: string | null; sourcingRequestId?: string | null }): TransferInput[] {
  return o.allocation.lines.filter((l) => l.amountMinor > 0).map((l) => {
    const payee = l.role === "platform" ? null : (o.payees as Record<string, string | null | undefined>)[l.role];
    if (l.role !== "platform" && !payee) throw new Error(`No payee recorded for ${l.role}.`);
    return { from: acct.escrow(o.escrowRef), to: l.role === "platform" ? acct.platform : acct.available(payee!), amountMinor: l.amountMinor, currency: o.currency, entryType: l.entryType as EntryType, idempotencyKey: `settle:${o.settlementId}:${l.role}`, orderId: o.orderId ?? null, sourcingRequestId: o.sourcingRequestId ?? null, settlementId: o.settlementId };
  });
}

export function refundTransfer(o: { escrowRef: string; buyerId: string; amountMinor: number; currency: string; key: string; orderId?: string | null }): TransferInput {
  return { from: acct.escrow(o.escrowRef), to: acct.available(o.buyerId), amountMinor: o.amountMinor, currency: o.currency, entryType: "refund", idempotencyKey: `refund:${o.key}`, orderId: o.orderId ?? null };
}

/** Reserve money for a sourcing request (spec §19): available -> reserved. */
export function reserveTransfer(o: { userId: string; amountMinor: number; currency: string; key: string; sourcingRequestId?: string | null }): TransferInput {
  return { from: acct.available(o.userId), to: acct.reserved(o.userId), amountMinor: o.amountMinor, currency: o.currency, entryType: "wallet_reservation", idempotencyKey: `reserve:${o.key}`, sourcingRequestId: o.sourcingRequestId ?? null };
}
export function releaseReservationTransfer(o: { userId: string; amountMinor: number; currency: string; key: string; sourcingRequestId?: string | null }): TransferInput {
  return { from: acct.reserved(o.userId), to: acct.available(o.userId), amountMinor: o.amountMinor, currency: o.currency, entryType: "reservation_release", idempotencyKey: `release:${o.key}`, sourcingRequestId: o.sourcingRequestId ?? null };
}
/** Approved quote: the reserved money moves into the sourcing escrow. */
export function reservationToEscrowTransfer(o: { userId: string; sourcingId: string; amountMinor: number; currency: string; key: string }): TransferInput {
  return { from: acct.reserved(o.userId), to: acct.escrow(o.sourcingId), amountMinor: o.amountMinor, currency: o.currency, entryType: "escrow_reservation", idempotencyKey: `escrow:${o.key}`, sourcingRequestId: o.sourcingId };
}

/** Reconciliation: every transaction balances, and the whole ledger sums to zero. Returns problems (empty = clean). */

export function reconcile(ledger: readonly LedgerEntry[]): string[] {
  const problems: string[] = []; const byTxn = new Map<string, number>(); let total = 0;
  for (const e of ledger) { if (e.status !== "posted") continue; const d = e.direction === "credit" ? e.amountMinor : -e.amountMinor; byTxn.set(e.transactionRef, (byTxn.get(e.transactionRef) ?? 0) + d); total += d; }
  for (const [ref, v] of byTxn) if (v !== 0) problems.push(`Transaction ${ref} is out of balance by ${v}.`);
  if (total !== 0) problems.push(`Ledger does not sum to zero (off by ${total}).`);
  const keys = new Set<string>(); for (const e of ledger) { if (keys.has(e.idempotencyKey)) problems.push(`Duplicate idempotency key ${e.idempotencyKey}.`); keys.add(e.idempotencyKey); }
  return problems;
}
