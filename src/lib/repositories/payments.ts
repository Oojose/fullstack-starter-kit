import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import type { PaymentIntent } from "@/types/domain";
import * as mockDb from "@/lib/mock-db";

export const paymentsRepository = {
  async listForUser(): Promise<PaymentIntent[]> {
    if (!isProductionMode) return mockDb.listPayments();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("payments").select("*").order("created_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({
      id: r.id, orderId: r.order_id, amount: Number(r.amount), currency: r.currency,
      rail: r.rail, status: r.status, createdAt: r.created_at,
    }));
  },
};
