import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import { DEFAULT_SERVICE_CHARGE_PCT, type ReceiptLine, type ReceiptRole } from "@/shared/fees";

export interface ReceiptView { id: string; receiptNo: string; orderId: string | null; sourcingRequestId: string | null; role: ReceiptRole; currency: string; lines: ReceiptLine[]; totalMinor: number; issuedAt: string; itemSummary: string }
/** What the signed-in person is charged as a seller: the current rate, and whether their first deal is still free. */
export interface ServiceChargeView { commissionPct: number; firstDealFree: boolean }

function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }

export const receiptsRepository = {
  /** The caller's own receipts, newest first. Row-level security limits the rows to the owner; receipts are written only by the server. */
  async list(limit = 50): Promise<ReceiptView[]> {
    const { data, error } = await client().from("receipts").select("id, receipt_no, order_id, sourcing_request_id, role, currency, lines, total_minor, issued_at").order("issued_at", { ascending: false }).limit(limit);
    if (error) throw new RepositoryError(error.message, "network");
    const rows = data ?? [];
    const orderIds = [...new Set(rows.flatMap((r) => (r.order_id ? [r.order_id] : [])))];
    const requestIds = [...new Set(rows.flatMap((r) => (r.sourcing_request_id ? [r.sourcing_request_id] : [])))];
    const [{ data: orders }, { data: requests }] = await Promise.all([
      orderIds.length ? client().from("order_summaries").select("id, item_summary").in("id", orderIds) : Promise.resolve({ data: [] }),
      requestIds.length ? client().from("sourcing_requests").select("id, product_type").in("id", requestIds) : Promise.resolve({ data: [] }),
    ]);
    const names = new Map<string, string>([
      ...(orders ?? []).map((o): [string, string] => [o.id as string, (o.item_summary as string | null) ?? ""]),
      ...(requests ?? []).map((q): [string, string] => [q.id as string, (q.product_type as string | null) ?? ""]),
    ]);
    return rows.map((r) => ({
      id: r.id, receiptNo: r.receipt_no, orderId: r.order_id, sourcingRequestId: r.sourcing_request_id, role: r.role as ReceiptRole, currency: r.currency, lines: r.lines as unknown as ReceiptLine[],
      totalMinor: Number(r.total_minor), issuedAt: r.issued_at, itemSummary: names.get((r.order_id ?? r.sourcing_request_id)!) || (r.sourcing_request_id ? "Sourcing request" : "Order"),
    }));
  },

  async serviceCharge(): Promise<ServiceChargeView> {
    const { data, error } = await client().rpc("my_service_charge");
    if (error) throw new RepositoryError(error.message, "network");
    const j = (data ?? {}) as { commissionPct?: number; firstDealFree?: boolean };
    return { commissionPct: Number(j.commissionPct ?? DEFAULT_SERVICE_CHARGE_PCT), firstDealFree: Boolean(j.firstDealFree) };
  },
};
