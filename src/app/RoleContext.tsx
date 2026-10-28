import { clearOfflineCaches } from "@/lib/pwa";
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";
import type { Role } from "@/types/domain";
import { isProductionMode } from "@/lib/app-mode";
import { supabase } from "@/lib/supabase";
import { profilesRepository } from "@/lib/repositories";
import { useQueryClient } from "@tanstack/react-query";
import { PERSONAS, personaById, type Persona } from "@/lib/demo/personas";
import { currentPersona, setPersonaId, clearPersona, subscribeIdentity } from "@/lib/demo/identity";

/**
 * §10: in production, role comes from authenticated backend data (Supabase Auth session +
 * the `profiles` table), never from anything the browser can edit. localStorage is ONLY the
 * backing store in demo mode, which has no real backend to authenticate against.
 *
 * Both providers expose the same shape so the ~15 feature files that already call useRole()
 * don't need to change: role, loading, signOut. `setRole` still exists for demo mode; in
 * production it's a controlled no-op — role changes there are a server-side process (§10),
 * not a browser action, so calling it warns instead of pretending to work.
 */
interface RoleContextValue {
  role: Role | null;
  setRole: (role: Role) => void;
  loading: boolean;
  userId: string | null;
  signOut: () => Promise<void>;
  /** Demo mode only: WHO this tab is acting as. Null in production (identity comes from the auth session). */
  persona: Persona | null;
  setPersona: (id: string) => void;
}
const RoleContext = createContext<RoleContextValue | null>(null);

/** Demo identity is per TAB (sessionStorage) while the data is shared across tabs — so two tabs can be two people. */
function DemoRoleProvider({ children }: PropsWithChildren) {
  const qc = useQueryClient();
  const [personaIdState, setPersonaIdState] = useState<string | null>(() => currentPersona()?.id ?? null);
  useEffect(() => subscribeIdentity(() => { setPersonaIdState(currentPersona()?.id ?? null); qc.clear(); }), [qc]);
  const persona = personaById(personaIdState);
  const setPersona = (id: string) => setPersonaId(id);
  const setRole = (r: Role) => { const first = PERSONAS.find((p) => p.role === r); if (first) setPersonaId(first.id); };
  const signOut = async () => { clearPersona(); await clearOfflineCaches(); };
  return <RoleContext.Provider value={{ role: persona?.role ?? null, setRole, loading: false, userId: persona?.id ?? null, signOut, persona, setPersona }}>{children}</RoleContext.Provider>;
}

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

  return <RoleContext.Provider value={{ role, setRole, loading, userId, signOut, persona: null, setPersona: () => {} }}>{children}</RoleContext.Provider>;
}

export function RoleProvider({ children }: PropsWithChildren) {
  return isProductionMode ? <ProductionRoleProvider>{children}</ProductionRoleProvider> : <DemoRoleProvider>{children}</DemoRoleProvider>;
}

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
}
