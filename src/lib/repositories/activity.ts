import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import * as mockDb from "@/lib/mock-db";

export type CheckinStatus = "assigned" | "heading_to_seller" | "at_seller" | "picked_up" | "heading_to_buyer" | "at_buyer" | "delivered" | "issue";
export interface Checkin { id: string; orderId: string; status: CheckinStatus; note: string | null; createdAt: string }

/** Backs the seller/buyer-visible agent activity trail — the "monitor agent movement" feature. */
export const agentActivityRepository = {
  async listForOrder(orderId: string): Promise<Checkin[]> {
    if (!isProductionMode) return mockDb.listCheckins(orderId);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("agent_checkins").select("*").eq("order_id", orderId).order("created_at");
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, orderId: r.order_id, status: r.status, note: r.note, createdAt: r.created_at }));
  },

  async checkIn(orderId: string, status: CheckinStatus, note?: string): Promise<Checkin> {
    if (!isProductionMode) return mockDb.addCheckin(orderId, status, note);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("log-agent-checkin", { body: { orderId, status, note } });
    if (error) throw new RepositoryError(error.message, "business");
    const r = data.checkin;
    return { id: r.id, orderId: r.order_id, status: r.status, note: r.note, createdAt: r.created_at };
  },
};
