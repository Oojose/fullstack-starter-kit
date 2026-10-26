import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import * as mockDb from "@/lib/mock-db";

export type CallChannel = "whatsapp" | "telegram" | "tes_voice";
export type CallOutcome = "completed" | "missed" | "no_answer" | "failed";
export type CallLogInput =
  | { orderId: string; dealId?: never; counterpartyId: string; channel: CallChannel; outcome: CallOutcome; durationSeconds?: number; note?: string }
  | { dealId: string; orderId?: never; counterpartyId: string; channel: CallChannel; outcome: CallOutcome; durationSeconds?: number; note?: string };

/**
 * Manual call logging — see migration 0010 and log-call's Edge Function comment for why this
 * isn't (and can't honestly be) automatic capture of WhatsApp/Telegram voice calls.
 */
export type CallStart = { ok: true; sessionId: string; url: string } | { ok: false; code: string; message: string };
export const callsRepository = {
  /** In-app voice/video (production only, needs the calling provider). Demo mode says so instead of pretending. */
  async start(input: { orderId?: string; dealId?: string; kind: "audio" | "video" }): Promise<CallStart> {
    if (!isProductionMode) return { ok: false, code: "provider_not_connected", message: "In-app calling isn't available in the demo. Use WhatsApp or Telegram and log the call." };
    return callInvoke({ action: "start", ...input });
  },
  /** A call someone started that hasn't ended or expired (RLS limits this to the caller's own orders/deals). */
  async activeSession(scope: { orderId?: string; dealId?: string }): Promise<{ id: string; kind: "audio" | "video"; startedBy: string } | null> {
    if (!isProductionMode || !supabase) return null;
    let q = supabase.from("call_sessions").select("id, kind, started_by").in("status", ["ringing", "active"]).gt("expires_at", new Date().toISOString()).order("started_at", { ascending: false }).limit(1);
    q = scope.orderId ? q.eq("order_id", scope.orderId) : q.eq("deal_id", scope.dealId!);
    const { data } = await q.maybeSingle();
    return data ? { id: data.id, kind: data.kind, startedBy: data.started_by } : null;
  },
  async join(sessionId: string): Promise<CallStart> { return callInvoke({ action: "join", sessionId }); },
  async end(sessionId: string): Promise<void> { await callInvoke({ action: "end", sessionId }); },

  async log(input: CallLogInput): Promise<void> {
    if (!isProductionMode) { await mockDb.logCall(input); return; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.functions.invoke("log-call", { body: input });
    if (error) throw new RepositoryError(error.message, "business");
  },
};

async function callInvoke(body: Record<string, unknown>): Promise<CallStart> {
  if (!supabase) throw notConfiguredError("Supabase");
  const { data, error } = await supabase.functions.invoke("call-session", { body });
  if (error) {
    try { const b = await (error as unknown as { context: Response }).context.json(); return { ok: false, code: b.code ?? "error", message: b.error ?? error.message }; } catch { return { ok: false, code: "error", message: error.message }; }
  }
  return data?.ok ? { ok: true, sessionId: data.sessionId ?? "", url: data.url ?? "" } : { ok: false, code: data?.code ?? "error", message: data?.error ?? "The call couldn't be started." };
}
