import { createClient } from "@supabase/supabase-js";

/**
 * §14 hard rule: only the publishable anon key ever reaches the browser.
 * The service-role key must live in Edge Functions only — never import it here.
 */
const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = url && anonKey ? createClient(url, anonKey) : null;

export const isSupabaseConfigured = Boolean(supabase);
