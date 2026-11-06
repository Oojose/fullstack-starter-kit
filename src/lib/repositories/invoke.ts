import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

/**
 * Call an Edge Function and surface ITS message (e.g. "That account isn't in the name Musa Bello") instead of the generic "non-2xx status code".
 * Pass `idempotencyKey` (see useIdempotencyKey) for anything that creates an order, a deal or moves money: a retry then cannot do it twice.
 */
export async function invokeFn<T = unknown>(name: string, body: Record<string, unknown>, opts: { idempotencyKey?: string } = {}): Promise<T> {
  if (!supabase) throw notConfiguredError("Supabase");
  const { data, error } = await supabase.functions.invoke(name, { body, ...(opts.idempotencyKey ? { headers: { "Idempotency-Key": opts.idempotencyKey } } : {}) });
  if (error) {
    let message = error.message;
    try { const ctx = (error as { context?: Response }).context; if (ctx && typeof ctx.json === "function") { const j = await ctx.clone().json(); if (j?.error) message = String(j.error); } } catch { /* keep the generic message */ }
    throw new RepositoryError(message, error.name === "FunctionsFetchError" ? "network" : "business");
  }
  return data as T;
}
