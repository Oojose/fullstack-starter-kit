import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import type { DeliveryOffer } from "@/types/domain";
import * as mockDb from "@/lib/mock-db";

/** The agent's delivery-job queue — distinct from Deals (brokering). docs/JOURNEYS.md Stage 4. */
export const deliveryRepository = {
  async listOffers(): Promise<DeliveryOffer[]> {
    if (!isProductionMode) return mockDb.listDeliveryOffers();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Not signed in.", "auth");
    const { data, error } = await supabase.from("delivery_offer_details")
      .select("*").eq("agent_id", auth.user.id).eq("offer_status", "offered");
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({
      orderId: r.order_id, itemSummary: r.item_summary, pickupCity: r.pickup_city, deliveryCity: r.delivery_city,
      distanceKm: r.distance_km != null ? Number(r.distance_km) : null, estimatedMinutes: r.estimated_minutes,
      deliveryFee: r.delivery_fee != null ? Number(r.delivery_fee) : null, offeredAt: r.offered_at,
    }));
  },

  async accept(orderId: string): Promise<void> {
    if (!isProductionMode) { await mockDb.acceptDelivery(orderId); return; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.functions.invoke("accept-delivery", { body: { orderId } });
    if (error) throw new RepositoryError(error.message, "business");
  },

  async decline(orderId: string): Promise<void> {
    if (!isProductionMode) { await mockDb.declineDelivery(orderId); return; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.functions.invoke("decline-delivery", { body: { orderId } });
    if (error) throw new RepositoryError(error.message, "business");
  },
};
