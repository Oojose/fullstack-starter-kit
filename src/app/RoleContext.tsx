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
  /** A recoverable bootstrap error is not the same as a signed-out session. */
  profileError: string | null;
  retryProfile: () => Promise<void>;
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
  const [profileError, setProfileError] = useState<string | null>(null);
  const cancelled = useRef(false);
  const loadSequence = useRef(0);

  const loadProfile = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setProfileError(null);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        if (cancelled.current || sequence !== loadSequence.current) return;
        setRoleState(null);
        setRoles([]);
        setUserId(null);
        return;
      }

      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) {
        if (cancelled.current || sequence !== loadSequence.current) return;
        setRoleState(null);
        setRoles([]);
        setUserId(null);
        return;
      }

      if (cancelled.current || sequence !== loadSequence.current) return;
      setUserId(auth.user.id);
      const profile = await profilesRepository.me();
      if (!profile) throw new Error("The signed-in account has no profile.");
      // Role loading is required: silently replacing a failed role lookup with [] hides
      // missing backend functions and makes role switching appear broken.
      const held = await profilesRepository.roles();
      if (cancelled.current || sequence !== loadSequence.current) return;
      setRoleState(profile.role);
      setRoles(held.includes(profile.role) ? held : [...held, profile.role]);
    } catch {
      if (cancelled.current || sequence !== loadSequence.current) return;
      // Keep any previously loaded identity and role. A temporary API failure must never
      // be interpreted as a sign-out or send a signed-in person to the login screen.
      setProfileError("We couldn't load your account and role details. We haven't signed you out. Check your connection and try again.");
    } finally {
      if (!cancelled.current && sequence === loadSequence.current) setLoading(false);
    }
  }, []);

  const retryProfile = useCallback(async () => {
    setLoading(true);
    await loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    cancelled.current = false;
    if (!supabase) { setLoading(false); return; }
    void loadProfile();
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;

      // An Auth identity transition invalidates every query from the previous account.
      // Reset the role immediately so protected routes cannot render while the new
      // profile is being loaded; clear the cache after in-flight queries are cancelled.
      loadSequence.current += 1;
      setRoleState(null);
      setRoles([]);
      setProfileError(null);
      void qc.cancelQueries().finally(() => qc.clear());

      if (event === "SIGNED_OUT") {
        setUserId(null);
        setLoading(false);
        return;
      }

      setUserId(session?.user?.id ?? null);
      setLoading(true);
      // Leave the Auth callback before issuing another Auth request.
      setTimeout(() => { if (!cancelled.current) void loadProfile(); }, 0);
    });
    return () => { cancelled.current = true; loadSequence.current += 1; sub.subscription.unsubscribe(); };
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
    setRoleState(null);              // never keep rendering the previous persona if the refresh fails
    setRoles([]);
    setLoading(true);
    await loadProfile();
  };
  const addRole = async (next: Role) => { await profilesRepository.addRole(next); await loadProfile(); };
  const signOut = async () => { const leaving = userId; await qc.cancelQueries(); qc.clear(); await supabase?.auth.signOut(); loadSequence.current += 1; setRoleState(null); setRoles([]); setUserId(null); setProfileError(null); setLoading(false); await clearOfflineCaches(); clearAllDrafts(); if (leaving) { try { clearOutbox(window.localStorage, leaving); } catch { /* storage blocked: nothing was queued */ } } };

  return <RoleContext.Provider value={{ role, roles, setRole, switchRole, addRole, loading, profileError, retryProfile, userId, signOut }}>{children}</RoleContext.Provider>;
}

export const RoleProvider = ProductionRoleProvider;

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
}
