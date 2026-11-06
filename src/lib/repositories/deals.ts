import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import { invokeFn } from "./invoke";
import type { Deal, DealStatus, Order } from "@/types/domain";

/**
 * Supports any of the three proposing roles — see create-deal's Edge
 * Function comment for exactly what each role needs to supply. buyerId/sellerId (people found by exact phone number or username) are both
 * optional here because which one is required depends on the caller's own role, enforced
 * server-side; the frontend form only shows the field that's actually needed.
 */
export interface ProposeDealInput {
  buyerId?: string; sellerId?: string; itemSummary: string; estimatedValue: number; currency: string; commissionPct?: number;
}

export const dealsRepository = {
  /** `idempotencyKey`: one per click of "Propose deal" (useIdempotencyKey), so a retry cannot propose it twice. */
  async propose(input: ProposeDealInput, idempotencyKey?: string): Promise<Deal> {
    const data = await invokeFn<{ deal: Parameters<typeof fromRow>[0] }>("create-deal", { ...input }, { idempotencyKey });
    return fromRow(data.deal);
  },

  /** Whichever side (buyer or seller) didn't propose it accepts the terms. Once both sides
   *  have accepted, an order is created — see accept-deal's comment. */
  async acceptTerms(dealId: string): Promise<{ deal: Deal; order: Order | null }> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("accept-deal", { body: { dealId } });
    if (error) throw new RepositoryError(error.message, "business");
    return { deal: fromRow(data.deal), order: data.order ? orderFromRow(data.order) : null };
  },

  /** Deals a buyer or seller is party to — same underlying query as listForAgent; RLS scopes
   *  the result to whatever the authenticated caller can actually see. */
  async listForUser(): Promise<Deal[]> { return this.listForAgent(); },

  async listForAgent(): Promise<Deal[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("deal_summaries").select("*").order("updated_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map(fromRow);
  },

  async get(dealId: string): Promise<Deal | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("deal_summaries").select("*").eq("id", dealId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? fromRow(data) : null;
  },

  async advance(dealId: string, toStatus: DealStatus): Promise<void> {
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
