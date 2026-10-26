import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import * as mockDb from "@/lib/mock-db";
import type { InboxItem } from "@/types/domain";

export interface AppNotification {
  id: string; eventType: string; title: string; body: string; readAt: string | null; createdAt: string;
  relatedOrderId: string | null; relatedDealId: string | null;
}

export const notificationsRepository = {
  async list(): Promise<AppNotification[]> {
    if (!isProductionMode) return mockDb.listNotifications();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(50);
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({
      id: r.id, eventType: r.event_type, title: r.title, body: r.body, readAt: r.read_at, createdAt: r.created_at,
      relatedOrderId: r.related_order_id, relatedDealId: r.related_deal_id,
    }));
  },

  async markAllRead(ids: string[]): Promise<void> {
    if (!isProductionMode) { await mockDb.markNotificationsRead(ids); return; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).in("id", ids);
    if (error) throw new RepositoryError(error.message, "network");
  },

  async markRead(notificationId: string): Promise<void> {
    if (!isProductionMode) { await mockDb.markNotificationsRead([notificationId]); return; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", notificationId);
    if (error) throw new RepositoryError(error.message, "network");
  },
};

/** @deprecated kept only so any remaining InboxItem-shaped call sites still type-check during migration. */
export type { InboxItem };
