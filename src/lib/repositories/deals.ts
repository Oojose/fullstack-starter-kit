import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import type { Deal, DealStatus, Order } from "@/types/domain";
import * as mockDb from "@/lib/mock-db";

/**
 * Supports any of the three proposing roles — see create-deal's Edge
 * Function comment for exactly what each role needs to supply. buyerEmail/sellerId are both
 * optional here because which one is required depends on the caller's own role, enforced
 * server-side; the frontend form only shows the field that's actually needed.
 */
export interface ProposeDealInput {
  buyerEmail?: string; sellerId?: string; itemSummary: string; estimatedValue: number; currency: string; commissionPct?: number;
}

export const dealsRepository = {
  async propose(input: ProposeDealInput): Promise<Deal> {
    if (!isProductionMode) {
      return mockDb.createDeal({ buyerEmail: input.buyerEmail, sellerId: input.sellerId, itemSummary: input.itemSummary, estimatedValue: input.estimatedValue, currency: input.currency, commissionPct: input.commissionPct ?? 2.5 });
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("create-deal", { body: input });
    if (error) throw new RepositoryError(error.message, "business");
    return fromRow(data.deal);
  },

  /** Whichever side (buyer or seller) didn't propose it accepts the terms. Once both sides
   *  have accepted, an order is created — see accept-deal's comment. */
  async acceptTerms(dealId: string): Promise<{ deal: Deal; order: Order | null }> {
    if (!isProductionMode) {
      const { deal, order } = await mockDb.acceptDeal(dealId);
      return { deal, order };
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("accept-deal", { body: { dealId } });
    if (error) throw new RepositoryError(error.message, "business");
    return { deal: fromRow(data.deal), order: data.order ? orderFromRow(data.order) : null };
  },

  /** Deals a buyer or seller is party to — same underlying query as listForAgent; RLS scopes
   *  the result to whatever the authenticated caller can actually see. */
  async listForUser(): Promise<Deal[]> { return this.listForAgent(); },

  async listForAgent(): Promise<Deal[]> {
    if (!isProductionMode) return mockDb.listDeals();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("deal_summaries").select("*").order("updated_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map(fromRow);
  },

  async get(dealId: string): Promise<Deal | null> {
    if (!isProductionMode) return mockDb.getDeal(dealId);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("deal_summaries").select("*").eq("id", dealId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? fromRow(data) : null;
  },

  async advance(dealId: string, toStatus: DealStatus): Promise<void> {
    if (!isProductionMode) { await mockDb.advanceDeal(dealId, toStatus); return; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.functions.invoke("advance-deal", { body: { dealId, toStatus } });
    if (error) throw new RepositoryError(error.message, "business");
  },
};

// deno-lint-ignore no-explicit-any
function fromRow(row: any): Deal {
  return {
    id: row.id, agentId: row.agent_id, buyerId: row.buyer_id, buyerName: row.buyer_name,
    sellerId: row.seller_id, sellerName: row.seller_name, orderId: row.order_id, status: row.status,
    itemSummary: row.item_summary, estValue: Number(row.estimated_value), currency: row.currency, commissionPct: Number(row.commission_pct),
    initiatorRole: row.initiator_role ?? null, buyerAcceptedAt: row.buyer_accepted_at ?? null, sellerAcceptedAt: row.seller_accepted_at ?? null,
    lastActivity: row.updated_at,
  };
}

// deno-lint-ignore no-explicit-any
function orderFromRow(row: any): Order {
  return {
    id: row.id, buyerId: row.buyer_id, buyerName: row.buyer_name ?? "", sellerId: row.seller_id, sellerName: row.seller_name ?? "",
    agentId: row.agent_id, status: row.status, total: Number(row.total), currency: row.currency,
    deliveryDeadline: row.delivery_deadline, riskState: row.risk_state, itemSummary: row.item_summary, createdAt: row.created_at,
  };
}
