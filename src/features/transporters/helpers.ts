/** Pure helpers for the transporter screens (tested in src/test/transporters.test.ts). */
import type { KnownTransporter } from "@/lib/repositories/transporters";

export function transporterBadge(t: Pick<KnownTransporter, "managed" | "claimed" | "hasPayout" | "autoPayout" | "bankName" | "accountLast4">): { tone: "success" | "pending" | "neutral"; label: string; detail: string } {
  if (!t.managed || t.claimed) {
    return { tone: "success", label: "On TES", detail: t.hasPayout && t.autoPayout && t.bankName ? `Paid automatically to ${t.bankName} ••••${t.accountLast4 ?? ""}` : "Paid into their TES wallet" };
  }
  if (t.hasPayout && t.bankName) return { tone: "pending", label: "Not on the app yet", detail: `Paid automatically to ${t.bankName} ••••${t.accountLast4 ?? ""} after the buyer confirms receipt` };
  return { tone: "neutral", label: "Not on the app yet", detail: "Add their bank account on an order so they're paid automatically" };
}

/** The payout state of one order, in words a buyer or seller understands. */
export function payoutStatusText(i: { orderStatus?: string; hasPayout?: boolean; payoutStatus?: string | null; payoutNote?: string | null }): string {
  if (i.payoutStatus === "completed") return "Paid to the transporter's bank account.";
  if (i.payoutStatus === "processing" || i.payoutStatus === "requested") return "Payout sent. Waiting for the bank to confirm.";
  if (i.payoutStatus === "failed") return i.payoutNote ?? "The payout didn't go through. Check the account details.";
  if (i.orderStatus === "SETTLED") return i.payoutNote ?? (i.hasPayout ? "Payout is on its way." : "Add their bank account so we can pay them.");
  return i.hasPayout ? "They'll be paid automatically once the buyer confirms receipt." : "Add their bank account so they're paid automatically once the buyer confirms receipt.";
}

export const validAccountNumber = (s: string) => /^\d{10}$/.test(s.replace(/[\s-]/g, ""));
