import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { Role } from "@/types/domain";

/** One person found by exact phone number or username. `username` is masked when it is a phone number. */
export interface PartyMatch { id: string; name: string; business: string | null; username: string; roles: Role[]; verified: boolean }

export const partiesRepository = {
  /** Finds ONE person by exact username or phone number, or null. There is deliberately no way to list people. Rate-limited by the database. */
  async find(query: string, role?: Role): Promise<PartyMatch | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.rpc("find_party", { p_query: query, p_role: role });
    if (error) {
      const tooFast = /too fast/i.test(error.message);   // the database's own wording, safe to show
      throw new RepositoryError(tooFast ? error.message : "We couldn't search right now. Try again.", tooFast ? "business" : "network");
    }
    if (!data) return null;
    const j = data as { id: string; name: string; business: string | null; username: string; roles: Role[]; verified: boolean };
    return { id: j.id, name: j.name, business: j.business ?? null, username: j.username, roles: j.roles ?? [], verified: Boolean(j.verified) };
  },
};
