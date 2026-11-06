import { clearOfflineCaches } from "@/lib/pwa";
import { clearAllDrafts } from "@/lib/useDraft";
import { clearOutbox } from "@/lib/outbox";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import type { Role } from "@/types/domain";
import { supabase } from "@/lib/supabase";
import { profilesRepository } from "@/lib/repositories";
import { useQueryClient } from "@tanstack/react-query";

/**
 * §10: the ACTIVE role comes from authenticated backend data (Supabase Auth session + `profiles.role`), never from anything the browser can edit.
 * A person can hold several roles (buyer, seller, transporter, sourcer) and acts as one at a time: `switchRole` asks the database, which only
 * allows roles the account holds, and every screen and permission check then follows the new active role. `setRole` stays a warning no-op.
 */
interface RoleContextValue {
  role: Role | null;
  /** Every role this account holds. */
  roles: Role[];
  setRole: (role: Role) => void;
  switchRole: (role: Role) => Promise<void>;
  addRole: (role: Role) => Promise<void>;
  loading: boolean;
  userId: string | null;
  signOut: () => Promise<void>;
}
const RoleContext = createContext<RoleContextValue | null>(null);

function ProductionRoleProvider({ children }: PropsWithChildren) {
  const qc = useQueryClient();
  const [role, setRoleState] = useState<Role | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const cancelled = useRef(false);

  const loadProfile = useCallback(async () => {
    const profile = await profilesRepository.me().catch(() => null);
    const held = profile ? await profilesRepository.roles().catch(() => [] as Role[]) : [];
    if (cancelled.current) return;
    setRoleState(profile?.role ?? null);
    setUserId(profile?.id ?? null);
    setRoles(profile ? (held.includes(profile.role) ? held : [...held, profile.role]) : []);
    setLoading(false);
  }, []);

  useEffect(() => {
    cancelled.current = false;
    if (!supabase) { setLoading(false); return; }
    void loadProfile();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      if (event === "SIGNED_OUT") { setRoleState(null); setRoles([]); setUserId(null); setLoading(false); return; }
      setLoading(true);
      // Leave the Auth callback before issuing another Auth request.
      setTimeout(() => { if (!cancelled.current) void loadProfile(); }, 0);
    });
    return () => { cancelled.current = true; sub.subscription.unsubscribe(); };
  }, [loadProfile]);

  const setRole = () => {
    // eslint-disable-next-line no-console
    console.warn("Use switchRole(): the role is changed by the database, and only to a role the account holds.");
  };
  const switchRole = async (next: Role) => {
    if (next === role) return;
    await profilesRepository.switchRole(next);
    await qc.cancelQueries();
    qc.clear();                      // nothing fetched as the old role may be shown as the new one
    await loadProfile();
  };
  const addRole = async (next: Role) => { await profilesRepository.addRole(next); await loadProfile(); };
  const signOut = async () => { const leaving = userId; await qc.cancelQueries(); qc.clear(); await supabase?.auth.signOut(); setRoleState(null); setRoles([]); setUserId(null); await clearOfflineCaches(); clearAllDrafts(); if (leaving) { try { clearOutbox(window.localStorage, leaving); } catch { /* storage blocked: nothing was queued */ } } };

  return <RoleContext.Provider value={{ role, roles, setRole, switchRole, addRole, loading, userId, signOut }}>{children}</RoleContext.Provider>;
}

export const RoleProvider = ProductionRoleProvider;

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
}
