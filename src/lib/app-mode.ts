/**
 * §25: explicit mode, never a silent fallback. Production must never quietly serve mock data —
 * if Supabase is unreachable in production mode, repositories throw and the UI shows a real
 * error state (see ErrorState usage throughout features/*), not fake content.
 */
export type AppMode = "demo" | "production";

export const APP_MODE: AppMode = (import.meta.env.VITE_APP_MODE as AppMode) ?? "demo";
export const isDemoMode = APP_MODE === "demo";
export const isProductionMode = APP_MODE === "production";
