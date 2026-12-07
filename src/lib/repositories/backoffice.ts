import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { AccountRequestRec, AdminUserRow } from "@/types/records";
import {
  type AdminOverview, type LeaderRole, type LeaderRow, type Range, type SeriesMetric, type Bucket, type SeriesPoint,
} from "@/lib/adminMetrics";

/**
 * The back office's read side. In production every call is one administrator-only database function (migration 0043 — the database re-checks
 * is_platform_admin, so hiding a menu item is never the protection).
 */
function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new RepositoryError(error.message, error.code === "42501" ? "auth" : "business");
  return data as T;
}
const iso = (d: Date) => d.toISOString();

export interface Page<T> { rows: T[]; total: number }
export interface AdminOrderRow { id: string; status: string; itemSummary: string; currency: string; totalMinor: number; buyerId: string; buyerName: string; sellerId: string; sellerName: string; transporterId: string | null; transporterName: string | null; createdAt: string; updatedAt: string }
export interface AdminSourcingRow { id: string; status: string; productType: string; category: string; currency: string; budgetMinor: number | null; clientId: string; clientName: string; sourcerId: string | null; sourcerName: string | null; createdAt: string; updatedAt: string }
export interface AdminWithdrawalRow { id: string; userId: string; userName: string; amountMinor: number; currency: string; status: string; providerRef: string | null; failureReason: string | null; requestedAt: string; processedAt: string | null; completedAt: string | null; stuck: boolean }
export interface WithdrawalRiskFlag { id: string; userId: string; userName: string; note: string; createdAt: string }
export interface AdminActiveRow { userId: string; name: string; role: string; actions: number; lastActive: string | null; isNew: boolean }
export interface ReconciliationRun {
  id: string; runAt: string; currency: string; severity: "ok" | "warning" | "critical";
  heldMinor: number; providerMinor: number | null; driftMinor: number | null;
  findings: { code: string; severity: "warning" | "critical"; message: string }[];
}
export type { AdminUserRow, AccountRequestRec, AdminOverview, LeaderRow, LeaderRole, SeriesPoint, SeriesMetric, Bucket };
export type ReviewStatus = "verified" | "pending" | "rejected" | "suspended";

/* eslint-disable @typescript-eslint/no-explicit-any */
export const backofficeRepository = {
  async overview(r: Range): Promise<AdminOverview> {
    return rpc<AdminOverview>("admin_overview", { p_from: iso(r.from), p_to: iso(r.to) });
  },

  async series(metric: SeriesMetric, r: Range, bucket: Bucket, currency?: string): Promise<SeriesPoint[]> {
    const rows = await rpc<any[]>("admin_timeseries", { p_from: iso(r.from), p_to: iso(r.to), p_bucket: bucket });
    return (rows ?? []).filter((x) => x.metric === metric && (x.currency === "" || x.currency === (currency ?? ""))).map((x) => ({ bucket: x.bucket, value: Number(x.value) }));
  },

  async leaderboard(role: LeaderRole, r: Range, limit = 10): Promise<LeaderRow[]> {
    const rows = await rpc<any[]>("admin_leaderboard", { p_role: role, p_from: iso(r.from), p_to: iso(r.to), p_limit: limit });
    return (rows ?? []).map((x) => ({ userId: x.user_id, name: x.name, currency: x.currency, rankValue: Number(x.rank_value ?? 0), rankMetric: x.rank_metric, stats: x.stats ?? {} }));
  },

  async mostActive(r: Range, role?: string, limit = 10): Promise<AdminActiveRow[]> {
    const rows = await rpc<any[]>("admin_most_active", { p_from: iso(r.from), p_to: iso(r.to), p_role: role ?? null, p_limit: limit });
    return (rows ?? []).map((x) => ({ userId: x.user_id, name: x.name, role: x.role, actions: Number(x.actions), lastActive: x.last_active, isNew: Boolean(x.is_new) }));
  },

  async listUsers(f: { role?: string; search?: string; limit?: number; offset?: number } = {}): Promise<Page<AdminUserRow>> {
    const rows = await rpc<any[]>("admin_list_users", { p_role: f.role ?? null, p_search: f.search ?? null, p_limit: f.limit ?? 50, p_offset: f.offset ?? 0 });
    return { total: Number(rows?.[0]?.total_count ?? 0), rows: (rows ?? []).map((x) => ({ id: x.id, name: x.name, email: x.email, role: x.role, verification: x.verification, isAdmin: Boolean(x.is_admin), createdAt: x.created_at, ordersCount: Number(x.orders_count), lastActive: x.last_active })) };
  },

  /** Sellers and Transporters (stored as "agent"). Sourcers have their own review screen. A note is always required and the decision is audited. */
  async reviewAccount(userId: string, role: "seller" | "agent", status: ReviewStatus, note: string): Promise<void> {
    if (!note.trim()) throw new RepositoryError("A note explaining the decision is required.", "validation");
    await rpc("admin_review_account", { p_user: userId, p_kind: role, p_status: status, p_note: note });
  },

  async listOrders(f: { status?: string; search?: string; from?: Date; to?: Date; limit?: number; offset?: number } = {}): Promise<Page<AdminOrderRow>> {
    const rows = await rpc<any[]>("admin_list_orders", { p_status: f.status ?? null, p_search: f.search ?? null, p_from: f.from ? iso(f.from) : null, p_to: f.to ? iso(f.to) : null, p_limit: f.limit ?? 50, p_offset: f.offset ?? 0 });
    return { total: Number(rows?.[0]?.total_count ?? 0), rows: (rows ?? []).map((x) => ({ id: x.id, status: x.status, itemSummary: x.item_summary, currency: x.currency, totalMinor: Number(x.total_minor), buyerId: x.buyer_id, buyerName: x.buyer_name, sellerId: x.seller_id, sellerName: x.seller_name, transporterId: x.transporter_id, transporterName: x.transporter_name, createdAt: x.created_at, updatedAt: x.updated_at })) };
  },

  async listSourcing(f: { status?: string; search?: string; limit?: number; offset?: number } = {}): Promise<Page<AdminSourcingRow>> {
    const rows = await rpc<any[]>("admin_list_sourcing", { p_status: f.status ?? null, p_search: f.search ?? null, p_limit: f.limit ?? 50, p_offset: f.offset ?? 0 });
    return { total: Number(rows?.[0]?.total_count ?? 0), rows: (rows ?? []).map((x) => ({ id: x.id, status: x.status, productType: x.product_type, category: x.category, currency: x.currency, budgetMinor: x.budget_minor == null ? null : Number(x.budget_minor), clientId: x.client_id, clientName: x.client_name, sourcerId: x.sourcer_id, sourcerName: x.sourcer_name, createdAt: x.created_at, updatedAt: x.updated_at })) };
  },

  async listWithdrawalStructuringFlags(): Promise<WithdrawalRiskFlag[]> {
    const rows = await rpc<any[]>("admin_list_withdrawal_structuring_flags", {});
    return (rows ?? []).map((x) => ({ id: x.flag_id, userId: x.user_id, userName: x.user_name, note: x.note, createdAt: x.created_at }));
  },

  async resolveWithdrawalStructuringFlag(flagId: string, note: string): Promise<void> {
    if (!note.trim()) throw new RepositoryError("A review note is required.", "validation");
    await rpc("admin_resolve_withdrawal_structuring_flag", { p_flag: flagId, p_note: note.trim() });
  },

  async listWithdrawals(f: { status?: string; limit?: number; offset?: number } = {}): Promise<Page<AdminWithdrawalRow>> {
    const rows = await rpc<any[]>("admin_list_withdrawals", { p_status: f.status ?? null, p_limit: f.limit ?? 50, p_offset: f.offset ?? 0 });
    return { total: Number(rows?.[0]?.total_count ?? 0), rows: (rows ?? []).map((x) => ({ id: x.id, userId: x.user_id, userName: x.user_name, amountMinor: Number(x.amount_minor), currency: x.currency, status: x.status, providerRef: x.provider_ref, failureReason: x.failure_reason, requestedAt: x.requested_at, processedAt: x.processed_at, completedAt: x.completed_at, stuck: Boolean(x.stuck) })) };
  },

  /** The daily money check, newest first. */
  async reconciliationRuns(limit = 30): Promise<ReconciliationRun[]> {
    const rows = await rpc<any[]>("admin_reconciliation_runs", { p_limit: limit });
    return (rows ?? []).map((x) => ({
      id: x.id, runAt: x.run_at, currency: x.currency, severity: x.severity, heldMinor: Number(x.held_minor),
      providerMinor: x.provider_minor == null ? null : Number(x.provider_minor), driftMinor: x.drift_minor == null ? null : Number(x.drift_minor),
      findings: Array.isArray(x.findings) ? x.findings : [],
    }));
  },

  async listAccountRequests(status?: string): Promise<AccountRequestRec[]> {
    const rows = await rpc<any[]>("admin_list_account_requests", { p_status: status ?? null, p_limit: 100, p_offset: 0 });
    return (rows ?? []).map((x) => ({ id: x.id, userId: x.user_id, userName: x.user_name, userEmail: x.user_email, role: x.role, kind: x.kind, status: x.status, reason: x.reason, resolutionNote: x.resolution_note, createdAt: x.created_at, resolvedAt: x.resolved_at }));
  },
  async resolveAccountRequest(id: string, status: "in_review" | "completed" | "declined", note: string): Promise<void> {
    if (!note.trim()) throw new RepositoryError("A note for the person is required.", "validation");
    await rpc("admin_resolve_account_request", { p_id: id, p_status: status, p_note: note });
  },
};
