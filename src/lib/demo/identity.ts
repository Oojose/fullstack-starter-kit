import { personaById, type Persona } from "./personas";

/** Identity is PER TAB (sessionStorage); the data store is SHARED across tabs (localStorage).
 *  That split is what lets one tab be the buyer and another the seller at the same time. */
const KEY = "tes_demo_persona";
const listeners = new Set<() => void>();

export function currentPersona(): Persona | null {
  try { return personaById(sessionStorage.getItem(KEY)); } catch { return null; }
}
export function requirePersona(): Persona {
  const p = currentPersona();
  if (!p) throw new Error("Choose who you're acting as first.");
  return p;
}
export function setPersonaId(id: string) { sessionStorage.setItem(KEY, id); listeners.forEach((l) => l()); }
export function clearPersona() { sessionStorage.removeItem(KEY); listeners.forEach((l) => l()); }
export function subscribeIdentity(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
