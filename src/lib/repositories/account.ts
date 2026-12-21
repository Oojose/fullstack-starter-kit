import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { AccountRequestRec } from "@/types/records";
import type { Role } from "@/types/domain";

export interface MyAccount { id: string; name: string; email: string | null; phone: string | null; country: string | null; role: Role; verification: string; username: string | null; identityNameLocked: boolean }
export type { AccountRequestRec };
import { usernameProblem } from "@/app/auth/identifier";
import { passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/passwordPolicy";
export { passwordProblem, MIN_PASSWORD_LENGTH };
function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
async function uid(): Promise<string> { const { data } = await client().auth.getUser(); if (!data.user) throw new RepositoryError("Not signed in.", "auth"); return data.user.id; }

/* eslint-disable @typescript-eslint/no-explicit-any */
export const accountRepository = {
  async get(): Promise<MyAccount> {
    const id = await uid();
    const { data, error } = await client().from("profiles").select("id, display_name, country, role, verification_status, username").eq("id", id).single();
    if (error) throw new RepositoryError(error.message, "network");
    // Contact details are not readable from the table (other parties on an order must never see them): the owner reads their own through my_contact().
    // Until the hardening migration is applied the direct read still works; afterwards only my_contact() does.
    const [{ data: contact, error: contactErr }, { data: authUser }, { data: identityNameLocked, error: identityLockError }] = await Promise.all([client().rpc("my_contact"), client().auth.getUser(), client().rpc("my_escrowpay_identity_name_locked")]);
    // During staged deployments only, tolerate PostgREST not knowing the new RPC yet. The database trigger remains the authoritative write guard.
    const missingIdentityLockRpc = identityLockError?.code === "PGRST202" || identityLockError?.code === "42883";
    if (identityLockError && !missingIdentityLockRpc) throw new RepositoryError(identityLockError.message, "network");
    let c = Array.isArray(contact) ? contact[0] : contact;
    if (contactErr) c = (await client().from("profiles").select("email, phone").eq("id", id).maybeSingle()).data;   // function not deployed yet: read the own row directly so a save can never blank the phone
    return { id: data.id, name: data.display_name, email: c?.email ?? authUser.user?.email ?? null, phone: c?.phone ?? null, country: data.country, role: data.role, verification: data.verification_status, username: data.username ?? null, identityNameLocked: identityNameLocked === true };
  },
  async update(patch: { name?: string; phone?: string | null; country?: string | null }): Promise<void> {
    if (patch.name !== undefined && patch.name.trim().length < 2) throw new RepositoryError("Enter your name (at least 2 characters).", "validation");
    if (patch.phone && !/^\+?[0-9 ()-]{7,20}$/.test(patch.phone)) throw new RepositoryError("Enter a valid phone number.", "validation");
    const id = await uid();
    const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.name !== undefined) row.display_name = patch.name.trim();
    if (patch.phone !== undefined) row.phone = patch.phone?.trim() || null;
    if (patch.country !== undefined) row.country = patch.country?.trim() || null;
    const { error } = await client().from("profiles").update(row).eq("id", id);
    if (error) throw new RepositoryError(error.message, "network");
  },
  /** Chooses the username people find you by. A phone sign-up's username is its verified number and cannot be changed; the database enforces every rule. */
  async setUsername(username: string): Promise<string> {
    const problem = usernameProblem(username); if (problem) throw new RepositoryError(problem, "validation");
    const { data, error } = await client().rpc("set_my_username", { p_username: username });
    if (error) throw new RepositoryError(error.message, "business");
    return data as string;
  },
  async changePassword(newPassword: string, confirm: string): Promise<void> {
    const problem = passwordProblem(newPassword, confirm); if (problem) throw new RepositoryError(problem, "validation");
    const { error } = await client().auth.updateUser({ password: newPassword });
    if (error) throw new RepositoryError(error.message, "auth");
  },
  /** Ends every other signed-in session (other browsers and devices) but keeps this one. */
  async signOutOtherDevices(): Promise<void> {
    const { error } = await client().auth.signOut({ scope: "others" });
    if (error) throw new RepositoryError(error.message, "auth");
  },
  async sendPasswordReset(email: string): Promise<void> {
    const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/sign-in` });
    if (error) throw new RepositoryError(error.message, "auth");
  },
  async listRequests(): Promise<AccountRequestRec[]> {
    const id = await uid();
    const { data, error } = await client().from("account_requests").select("*").eq("user_id", id).order("created_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map((x: any) => ({ id: x.id, userId: x.user_id, userName: "", userEmail: null, role: "buyer" as Role, kind: x.kind, status: x.status, reason: x.reason, resolutionNote: x.resolution_note, createdAt: x.created_at, resolvedAt: x.resolved_at }));
  },
  async createRequest(kind: "data_export" | "account_deletion", reason?: string): Promise<void> {
    const id = await uid();
    const { error } = await client().from("account_requests").insert({ user_id: id, kind, reason: reason?.trim().slice(0, 1000) || null });
    if (error) throw new RepositoryError(error.code === "23505" ? "You already have an open request of this kind." : error.message, error.code === "23505" ? "business" : "network");
  },
};
