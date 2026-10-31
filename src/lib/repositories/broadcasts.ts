import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

export interface BroadcastCandidate {
  userId: string; kind: "seller" | "sourcer"; name: string; city: string | null; trustScore: number | null; onTimeRate: number | null;
  verified: boolean; tradedBefore: boolean; ordersTogether: number; inArea: boolean;
}
export interface NewBroadcast {
  itemSummary: string; category: string; quantity: number; unit?: string; maxUnitPrice: number; currency?: string;
  city: string; state?: string; country?: string; latitude?: number | null; longitude?: number | null; radiusKm?: number;
  details?: string; audience: "sellers" | "sourcers" | "both"; inviteUserIds?: string[]; expiresInMinutes: number; rail?: "bank_transfer" | "card" | "mobile_money";
}
export interface FeedItem {
  broadcastId: string; role: "seller" | "sourcer"; itemSummary: string; category: string; quantity: number; unit: string | null; maxUnitPrice: number; currency: string;
  city: string; state: string | null; details: string | null; expiresAt: string; createdAt: string;
  outcome: "notified" | "claimed" | "lost" | "declined"; status: "open" | "claimed" | "expired" | "cancelled"; claimedUnitPrice: number | null; orderId: string | null;
}
export interface MyBroadcast {
  id: string; itemSummary: string; category: string; quantity: number; unit: string | null; maxUnitPrice: number; currency: string; city: string;
  status: "open" | "claimed" | "expired" | "cancelled"; expiresAt: string; createdAt: string; recipients: number;
  claimedRole: "seller" | "sourcer" | null; claimedBy: string | null; claimedName: string | null; claimedUnitPrice: number | null; orderId: string | null;
}

function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
/* eslint-disable @typescript-eslint/no-explicit-any */
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new RepositoryError(error.message, error.code === "42501" ? "auth" : "business");
  return data as T;
}

export const broadcastsRepository = {
  /** The popup: sellers (and Sourcers) who could take this, previously-traded ones first. Names and ratings only — never coordinates. */
  async candidates(i: { city: string; state?: string; category: string; item: string; radiusKm?: number; latitude?: number | null; longitude?: number | null }): Promise<BroadcastCandidate[]> {
    const rows = await rpc<any[]>("broadcast_candidates", { p_city: i.city, p_state: i.state ?? null, p_category: i.category, p_item: i.item, p_radius: i.radiusKm ?? 25, p_lat: i.latitude ?? null, p_lng: i.longitude ?? null });
    return (rows ?? []).map((r) => ({ userId: r.user_id, kind: r.kind, name: r.name, city: r.city, trustScore: r.trust_score == null ? null : Number(r.trust_score), onTimeRate: r.on_time_rate == null ? null : Number(r.on_time_rate), verified: !!r.verified, tradedBefore: !!r.traded_before, ordersTogether: Number(r.orders_together ?? 0), inArea: !!r.in_area }));
  },

  async create(b: NewBroadcast): Promise<{ id: string; recipients: number }> {
    return rpc("create_broadcast", { p: { ...b } });
  },

  async mine(): Promise<MyBroadcast[]> {
    const rows = await rpc<any[]>("my_broadcasts");
    return (rows ?? []).map((r) => ({ id: r.id, itemSummary: r.item_summary, category: r.category, quantity: Number(r.quantity), unit: r.unit, maxUnitPrice: Number(r.max_unit_price), currency: r.currency, city: r.city, status: r.status, expiresAt: r.expires_at, createdAt: r.created_at, recipients: Number(r.recipients ?? 0), claimedRole: r.claimed_role, claimedBy: r.claimed_by, claimedName: r.claimed_name, claimedUnitPrice: r.claimed_unit_price == null ? null : Number(r.claimed_unit_price), orderId: r.order_id }));
  },

  async cancel(id: string): Promise<void> { await rpc("cancel_broadcast", { p_id: id }); },

  /** What a seller or Sourcer in the area sees: open requests plus how their recent ones turned out. */
  async feed(): Promise<FeedItem[]> {
    const rows = await rpc<any[]>("my_broadcast_feed");
    return (rows ?? []).map((r) => ({ broadcastId: r.broadcast_id, role: r.role, itemSummary: r.item_summary, category: r.category, quantity: Number(r.quantity), unit: r.unit, maxUnitPrice: Number(r.max_unit_price), currency: r.currency, city: r.city, state: r.state, details: r.details, expiresAt: r.expires_at, createdAt: r.created_at, outcome: r.outcome, status: r.status, claimedUnitPrice: r.claimed_unit_price == null ? null : Number(r.claimed_unit_price), orderId: r.order_id }));
  },

  /** Fastest finger. Resolves for exactly one caller; everyone else gets an error starting "TAKEN". */
  async claim(id: string, unitPrice?: number): Promise<{ ok: boolean; role: "seller" | "sourcer"; orderId: string | null; unitPrice: number }> {
    return rpc("claim_broadcast", { p_id: id, p_unit_price: unitPrice ?? null });
  },
};
