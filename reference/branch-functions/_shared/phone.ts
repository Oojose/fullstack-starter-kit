/** Phone numbers for people who may not be on TES yet. Mirrors _norm_phone() in the database (migration 20261030120000). Pure. */
export function normalizePhone(input: unknown): string | null {
  const raw = String(input ?? "").trim();
  const plus = raw.replace(/[^0-9+]/g, "");
  if (/^\+[1-9][0-9]{7,14}$/.test(plus)) return plus;
  const digits = raw.replace(/[^0-9]/g, "");
  if (/^0[789][01][0-9]{8}$/.test(digits)) return "+234" + digits.slice(1);
  if (/^234[789][01][0-9]{8}$/.test(digits)) return "+" + digits;
  return null;
}
export const maskPhone = (p: string) => (p.length <= 6 ? p : `${p.slice(0, 4)}••••${p.slice(-3)}`);
/** A wa.me link with a ready message, so the seller can invite the transporter from their own WhatsApp (TES never messages them uninvited). */
export function whatsappInviteLink(phoneE164: string, text: string): string {
  return `https://wa.me/${phoneE164.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(text)}`;
}
