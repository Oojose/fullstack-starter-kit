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

/** Mirrors public._username_ok() in the database (migration 20261103100000): the server is the authority, this only saves a round trip. */
const RESERVED = /^(admin|administrator|root|support|help|official|moderator|staff|system|null|undefined)(_|[0-9]*$)|tes_?(team|staff|admin|support|official)/;
export function usernameProblem(input: string): string | null {
  const u = input.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,19}$/.test(u)) return "Use 3 to 20 letters, digits or underscores, starting with a letter.";
  if (RESERVED.test(u)) return "That name is reserved. Choose another.";
  return null;
}
