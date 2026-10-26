/** Deploy-level capability switches. A person's own crypto opt-in (lib/payment-prefs.ts) only
 *  takes effect if the capability is also enabled here — the deploy has to support it first. */
export const FEATURES = {
  ton: import.meta.env.VITE_ENABLE_TON === "true",
  telegram: import.meta.env.VITE_ENABLE_TELEGRAM === "true",
  whatsapp: import.meta.env.VITE_ENABLE_WHATSAPP === "true",
} as const;
