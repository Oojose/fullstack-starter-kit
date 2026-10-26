import { supabase as client } from "@/integrations/supabase/client";

/** Uses the project's connected Supabase (publishable key only in the browser). */
export const supabase = client as unknown as import("@supabase/supabase-js").SupabaseClient;

export const isSupabaseConfigured = Boolean(import.meta.env.VITE_SUPABASE_URL);
