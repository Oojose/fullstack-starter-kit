import { clearOfflineCaches } from "@/lib/pwa";
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";
import type { Role } from "@/types/domain";
import { supabase } from "@/lib/supabase";
import { profilesRepository } from "@/lib/repositories";
import { useQueryClient } from "@tanstack/react-query";

/**
 * §10: role comes from authenticated backend data (Supabase Auth session + the `profiles` table), never from anything the browser can edit.
 * `setRole` is a controlled no-op: role changes are a server-side process, not a browser action, so calling it warns instead of pretending to work.
 */
interface RoleContextValue {
  role: Role | null;
  setRole: (role: Role) => void;
  loading: boolean;
  userId: string | null;
  signOut: () => Promise<void>;
}
const RoleContext = createContext<RoleContextValue | null>(null);

function ProductionRoleProvider({ children }: PropsWithChildren) {
  const qc = useQueryClient();
  const [role, setRoleState] = useState<Role | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let cancelled = false;

    async function loadProfile() {
      const profile = await profilesRepository.me().catch(() => null);
      if (cancelled) return;
      setRoleState(profile?.role ?? null);
      setUserId(profile?.id ?? null);
      setLoading(false);
    }
    loadProfile();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      if (event === "SIGNED_OUT") { setRoleState(null); setUserId(null); setLoading(false); return; }
      setLoading(true);
      // Leave the Auth callback before issuing another Auth request.
      setTimeout(() => { if (!cancelled) void loadProfile(); }, 0);
    });
    return () => { cancelled = true; sub.subscription.unsubscribe(); };
  }, []);

  const setRole = () => {
    // eslint-disable-next-line no-console
    console.warn("Role is assigned by the account (profiles.role) and cannot be changed from the browser.");
  };
  const signOut = async () => { await qc.cancelQueries(); qc.clear(); await supabase?.auth.signOut(); setRoleState(null); setUserId(null); await clearOfflineCaches(); };

  return <RoleContext.Provider value={{ role, setRole, loading, userId, signOut }}>{children}</RoleContext.Provider>;
}

export const RoleProvider = ProductionRoleProvider;

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
}
