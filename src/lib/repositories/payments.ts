import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { PaymentIntent } from "@/types/domain";

function mapPayment(r: Record<string, unknown>): PaymentIntent {
  const metadata = (r.provider_metadata && typeof r.provider_metadata === "object" ? r.provider_metadata : {}) as Record<string, unknown>;
  const role = typeof metadata.payee_role === "string" && ["seller", "deal_agent", "delivery_agent", "platform"].includes(metadata.payee_role)
    ? metadata.payee_role as PaymentIntent["payeeRole"] : null;
  const fundingFeeMinor = Number(metadata.funding_fee_deducted_minor ?? 0);
  const fundingFeeMajor = Number.isSafeInteger(fundingFeeMinor) && fundingFeeMinor >= 0 ? fundingFeeMinor / 100 : null;
  return {
    id: String(r.id), orderId: String(r.order_id), amount: Number(r.amount), currency: String(r.currency),
    rail: r.rail as PaymentIntent["rail"], status: r.status as PaymentIntent["status"],
    createdAt: String(r.created_at), settledAt: typeof r.settled_at === "string" ? r.settled_at : null,
    payeeRole: role, payerId: typeof r.payer_id === "string" ? r.payer_id : null,
    payeeId: typeof r.payee_id === "string" ? r.payee_id : null,
    providerFeePayer: metadata.fee_payer === "payer" || metadata.fee_payer === "payee" ? metadata.fee_payer : null,
    providerStatus: typeof r.provider_last_status === "string" ? r.provider_last_status : null,
    providerSettlementStatus: typeof r.provider_settlement_status === "string" ? r.provider_settlement_status : null,
    providerFundedAmount: typeof r.provider_funded_amount === "number" ? r.provider_funded_amount : Number(r.provider_funded_amount ?? 0),
    providerFundingFeeDeductedAmount: fundingFeeMajor,
    providerReleasedAmount: typeof r.provider_released_amount === "number" ? r.provider_released_amount : Number(r.provider_released_amount ?? 0),
    providerRefundedAmount: typeof r.provider_refunded_amount === "number" ? r.provider_refunded_amount : Number(r.provider_refunded_amount ?? 0),
  };
}

export const paymentsRepository = {
  async listForUser(): Promise<PaymentIntent[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("payments").select("*").order("created_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map((r) => mapPayment(r as Record<string, unknown>));
  },

  async listForOrder(orderId: string): Promise<PaymentIntent[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("payments").select("*").eq("order_id", orderId).order("created_at", { ascending: true });
    if (error) throw new RepositoryError(error.message, "network");
    return (data ?? []).map((r) => mapPayment(r as Record<string, unknown>));
  },
};
