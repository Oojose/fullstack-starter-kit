import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { holderMatchesUser } from "../_shared/withdrawal.ts";
import { payoutsEnabled } from "../_shared/payout.ts";
import { providerConfig, resolveAccount, listBanks, ProviderError } from "../_shared/paymentProvider.ts";
import { tryAutoPayout } from "../_shared/autoPayout.ts";

/**
 * The buyer or the seller enters the bank account to pay a transporter who isn't on the app (a generated account). The BANK confirms the account holder's name and it
 * must match the name the transporter was added under — so nobody can point the fee at their own account. Saved as a verified payout account for that transporter,
 * with automatic payout switched on. If the order has already settled and the payout hadn't gone through, it is retried now.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const db = serviceClient();
    await enforceRateLimit(db, callerId, "transporter_payout_details", { limit: 10, windowMs: 3_600_000 }, "entering payout details");
    const { orderId, bankCode, accountNumber } = await req.json();
    const acct = String(accountNumber ?? "").replace(/[\s-]/g, "");
    if (!orderId || !bankCode || !/^\d{10}$/.test(acct)) throw new HttpError(400, "Choose the bank and enter the 10-digit account number.");

    const { data: order } = await db.from("orders").select("id, buyer_id, seller_id, agent_id, selected_delivery_agent_id, status, currency, delivery_fee, item_summary").eq("id", orderId).single();
    if (!order || ![order.buyer_id, order.seller_id].includes(callerId)) throw new HttpError(404, "Order not found.");
    const agentId = order.agent_id ?? order.selected_delivery_agent_id;
    if (!agentId) throw new HttpError(409, "This order has no transporter yet.");
    if (["CANCELLED", "REJECTED", "REFUNDED", "DISPUTED"].includes(order.status)) throw new HttpError(409, "This order is no longer active.");
    const { data: ap } = await db.from("agent_profiles").select("managed, claimed_at, display_name").eq("user_id", agentId).single();
    if (!ap?.managed || ap.claimed_at) throw new HttpError(409, "This transporter manages their own payout account in TES.");

    const cfg = providerConfig();
    if (!payoutsEnabled() || !cfg) throw new HttpError(409, "Bank payouts aren't connected yet, so we can't check or save this account.");
    let accountName: string;
    try { accountName = (await resolveAccount(cfg, { accountNumber: acct, bankCode: String(bankCode) })).accountName; }
    catch (e) { throw new HttpError(409, e instanceof ProviderError ? "The bank couldn't find that account. Check the bank and number." : "We couldn't check that account right now. Try again shortly."); }
    if (!holderMatchesUser(accountName, ap.display_name)) throw new HttpError(409, `That account isn't in the name ${ap.display_name}. Check the bank and number with them.`);
    const bank = (await listBanks(cfg)).find((x) => x.code === String(bankCode));
    if (!bank) throw new HttpError(400, "Unknown bank.");

    await db.from("payout_profiles").update({ is_default: false }).eq("user_id", agentId).eq("is_default", true);
    const { data: pp, error } = await db.from("payout_profiles").insert({ user_id: agentId, account_holder_name: accountName, bank_name: bank.name, bank_code: bank.code, account_identifier: acct, currency: "NGN", country: "NG", is_default: true }).select("id").single();
    if (error || !pp) throw new HttpError(500, "Couldn't save the account. Nothing was changed.");
    const now = new Date().toISOString();
    await db.from("payout_profiles").update({ verification_status: "verified", verified_at: now, verified_via: "bank_resolution" }).eq("id", pp.id);   // the insert trigger forces 'unverified'; the bank has now confirmed the holder
    await db.from("agent_profiles").update({ auto_payout: true }).eq("user_id", agentId);
    await db.from("audit_log").insert({ actor_user_id: callerId, action: "TRANSPORTER_PAYOUT_ACCOUNT_SET", entity_type: "order", entity_id: orderId, after_state: { bank: bank.name, last4: acct.slice(-4) } });
    const other = callerId === order.buyer_id ? order.seller_id : order.buyer_id;
    await db.from("notifications").insert({ user_id: other, event_type: "order_status_change", title: "Transporter payout account added", body: `${order.item_summary}: ${ap.display_name} will be paid automatically into ${bank.name} ••••${acct.slice(-4)} once the buyer confirms receipt.`, related_order_id: orderId });

    let payout: unknown = null;
    if (order.status === "SETTLED" && Number(order.delivery_fee ?? 0) > 0) {
      payout = await tryAutoPayout(db, { orderId, agentId, amountMinor: Math.round(Number(order.delivery_fee) * 100), currency: order.currency });
    }
    return jsonResponse({ ok: true, bankName: bank.name, accountLast4: acct.slice(-4), holder: accountName, payout });
  } catch (e) { return errorResponse(e); }
});
