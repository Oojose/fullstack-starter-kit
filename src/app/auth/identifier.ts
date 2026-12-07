import { normalizePhone } from "@/shared/phone";
import { isEmail } from "./passwordStrength";

/** What a person typed into "phone or email": a phone number (normalised to +234…) or an email address. Pure. */
export type Identifier = { kind: "phone"; phone: string } | { kind: "email"; email: string };

export function parseIdentifier(input: string): Identifier | null {
  const raw = input.trim();
  if (isEmail(raw)) return { kind: "email", email: raw };
  const phone = normalizePhone(raw);
  return phone ? { kind: "phone", phone } : null;
}

/** Convert a phone-shaped username to canonical E.164. It remains a username, not a verified contact number. */
export function normalizeUsername(input: string): string {
  const raw = input.trim().toLowerCase();
  const phone = /^[+0-9().\\s-]+$/.test(raw) ? normalizePhone(raw) : null;
  return phone ?? raw;
}

/** Mirrors public._username_ok() in the database. Phone-shaped handles are allowed only as chosen usernames on email accounts. */
const RESERVED = /^(admin|administrator|root|support|help|official|moderator|staff|system|null|undefined)(_|[0-9]*$)|tes_?(team|staff|admin|support|official)/;
export function usernameProblem(input: string): string | null {
  const u = normalizeUsername(input);
  if (/^\\+[1-9][0-9]{7,14}$/.test(u)) return null;
  if (!/^[a-z][a-z0-9_]{2,19}$/.test(u)) return "Use 3 to 20 letters, digits or underscores, or a valid phone number as your username.";
  if (RESERVED.test(u)) return "That name is reserved. Choose another.";
  return null;
}
