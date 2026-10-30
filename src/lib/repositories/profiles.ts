import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { Role } from "@/types/domain";

export interface Profile { id: string; role: Role; displayName: string; verificationStatus: string }

/** The role comes from here — authenticated backend data — never from localStorage (§10). */
export const profilesRepository = {
  async me(): Promise<Profile | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    const { data, error } = await supabase.from("profiles").select("id, role, display_name, verification_status").eq("id", auth.user.id).single();   // explicit columns: email/phone are not readable from the browser by design
    if (error) throw new RepositoryError(error.message, "auth");
    return { id: data.id, role: data.role, displayName: data.display_name, verificationStatus: data.verification_status };
  },
};
