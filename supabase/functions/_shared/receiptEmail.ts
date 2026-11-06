/** The receipt email: pure, no I/O. Everything that came from a person (item names) is HTML-escaped. */
import { formatMinor, receiptLineAmount, type ReceiptLine, type ReceiptRole } from "./fees.ts";

export interface ReceiptEmailInput {
  receiptNo: string; role: ReceiptRole; currency: string; lines: ReceiptLine[]; totalMinor: number; totalLabel: string;
  itemSummary: string; orderRef: string; issuedAt: string; appUrl: string | null;
  /** "Order" (default) or "Sourcing request". */
  subjectLabel?: string;
}
const ROLE_LABEL: Record<ReceiptRole, string> = { buyer: "Buyer", seller: "Seller", delivery_agent: "Transporter", deal_agent: "Deal agent", client: "Client", sourcer: "Sourcer" };
/** The first URL segment of the screen each role works in (transporters and deal agents share one). */
const ROLE_ROUTE: Record<ReceiptRole, string> = { buyer: "buyer", seller: "seller", delivery_agent: "transporter", deal_agent: "transporter", client: "buyer", sourcer: "sourcer" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const lineText = (l: ReceiptLine, currency: string) => `${l.label}: ${receiptLineAmount(l, currency, "-")}${l.note ? ` (${l.note})` : ""}`;

export function receiptEmail(r: ReceiptEmailInput): { subject: string; text: string; html: string } {
  const date = new Date(r.issuedAt).toISOString().slice(0, 10);
  const subject = `Your TES receipt ${r.receiptNo}`;
  const link = r.appUrl ? `${r.appUrl.replace(/\/$/, "")}/${ROLE_ROUTE[r.role]}/wallet?tab=receipts` : null;
  const text = [
    `TES receipt ${r.receiptNo}`, `Date: ${date}`, `${r.subjectLabel ?? "Order"}: ${r.orderRef} — ${r.itemSummary}`, `Your role: ${ROLE_LABEL[r.role]}`, "",
    ...r.lines.map((l) => lineText(l, r.currency)), "", `${r.totalLabel}: ${formatMinor(r.totalMinor, r.currency)}`, "",
    ...(link ? [`You can see this receipt any time in TES: ${link}`] : []), "This is a record of how the funds held in escrow were released. TES holds funds in escrow and releases them under the terms both parties agreed to.",
  ].join("\n");
  const rows = r.lines.map((l) => {
    const amount = escapeHtml(receiptLineAmount(l, r.currency));
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #e4e4e7">${escapeHtml(l.label)}${l.note ? `<br><span style="font-size:12px;color:#52525b">${escapeHtml(l.note)}</span>` : ""}</td><td style="padding:8px 0;border-bottom:1px solid #e4e4e7;text-align:right;white-space:nowrap">${amount}</td></tr>`;
  }).join("");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f6f6f6;font-family:Arial,Helvetica,sans-serif;color:#111111">
<div style="max-width:520px;margin:0 auto;padding:24px"><div style="background:#ffffff;border:1px solid #d4d4d8;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#52525b">TES receipt</p><h1 style="margin:0 0 4px;font-size:20px">${escapeHtml(r.receiptNo)}</h1>
<p style="margin:0 0 16px;font-size:13px;color:#52525b">${escapeHtml(date)} · ${escapeHtml(ROLE_LABEL[r.role])}</p>
<p style="margin:0 0 16px;font-size:14px">${escapeHtml(r.itemSummary)}<br><span style="font-size:12px;color:#52525b">${escapeHtml(r.subjectLabel ?? "Order")} ${escapeHtml(r.orderRef)}</span></p>
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px">${rows}
<tr><td style="padding:12px 0 0;font-weight:bold">${escapeHtml(r.totalLabel)}</td><td style="padding:12px 0 0;text-align:right;font-weight:bold;white-space:nowrap">${escapeHtml(formatMinor(r.totalMinor, r.currency))}</td></tr></table>
${link ? `<p style="margin:20px 0 0;font-size:13px"><a href="${escapeHtml(link)}" style="color:#15803d">View this receipt in TES</a></p>` : ""}
<p style="margin:16px 0 0;font-size:12px;color:#52525b">This is a record of how the funds held in escrow were released. TES holds funds in escrow and releases them under the terms both parties agreed to.</p>
</div></div></body></html>`;
  return { subject, text, html };
}
