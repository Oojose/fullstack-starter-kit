/**
 * Whether crypto settlement (TON escrow) is switched on for this account. Off by default —
 * traditional currency rails (bank transfer, card, mobile money) are the main transaction
 * path. This is a per-account preference, distinct from the global VITE_ENABLE_TON build
 * flag in feature-flags.ts, which controls whether the capability exists in this deploy at all.
 */
const KEY = "tes_crypto_enabled";
export function isCryptoEnabled(): boolean {
  return localStorage.getItem(KEY) === "true";
}
export function setCryptoEnabled(v: boolean) {
  localStorage.setItem(KEY, String(v));
}
