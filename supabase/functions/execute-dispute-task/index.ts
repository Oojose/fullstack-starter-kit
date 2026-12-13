import { serviceClient, authedClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { allocateDisputeResolution, toMinor } from "../_shared/settlement.ts";
import { allocateSourcingDispute } from "../_shared/sourcingSettlement.ts";
import { issueDisputeReceipts, issueSourcingRefundReceipts } from "../_shared/receipts.ts";

/**
 * Carries out ONE approved dispute execution task. The agreed or decided outcome becomes ledger transfers here and nowhere else;
 * nothing edits a balance directly. The database refuses to start a task that is not approved (and second-approved when required,
 * and past its appeal window), so this function cannot be used to skip an approval. Money moves in one atomic ledger call keyed by
 * the task, so a retry after a timeout cannot pay twice. Caller must be a finance operator.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const { taskId } = await req.json();
    if (!taskId) throw new HttpError(400, "taskId is required.");
    const { data: roles } = await authedClient(req).rpc("my_staff_roles");
    if (!Array.isArray(roles) || !roles.includes("finance_operator")) throw new HttpError(403, "Only a finance operator can run a payment task.");
    const db = serviceClient();
    const { data: task, error: beginErr } = await db.rpc("dispute_task_begin", { p_task: taskId });
    if (beginErr) throw new HttpError(409, beginErr.message);
    const fail = async (reason: string) => { await db.rpc("dispute_task_finish", { p_task: taskId, p_ok: false, p_ref: null, p_reason: reason }); return jsonResponse({ ok: false, error: reason }, 409); };

    if (task.kind !== "settlement") return await fail("This task is a manual action and is confirmed by the mediator.");
    const ins = task.instruction as { subject_type: string; subject_id: string; seller_bps: number };
    const bps = Number(ins.seller_bps);
    if (!Number.isInteger(bps) || bps < 0 || bps > 10000) return await fail("The agreed split is not valid.");

    if (ins.subject_type === "order") {
      const { data: order } = await db.from("orders").select("*").eq("id", ins.subject_id).single();
      if (!order) return await fail("Order not found.");
      if (order.status !== "DISPUTED") return await fail(`The order is ${order.status}; funds are not being held for a dispute. A mediator must apply the hold first.`);
      const { data: providerPayments } = await db.from("payments").select("payment_model,provider_name").eq("order_id", order.id);
      const providerHeld = (providerPayments ?? []).some((p: { payment_model: string | null; provider_name: string | null }) =>
        p.provider_name === "paystack" || p.provider_name === "escrowpay" ||
        p.payment_model === "escrowpay_marketplace" || p.payment_model === "paystack_marketplace_split");
      if (providerHeld) return await fail("This order uses provider-held escrow. Internal TES ledger settlement is blocked; a platform administrator must resolve it through the guarded provider release/refund workflow.");
      const feeMinor = toMinor(Number(order.delivery_fee ?? 0));
      const buyerShare = order.fee_payer === "buyer_pays" ? feeMinor : order.fee_payer === "split" ? Math.floor(feeMinor / 2) : 0;
      const escrowMinor = toMinor(Number(order.total)) + buyerShare;
      const a = allocateDisputeResolution({ escrowMinor, deliveryFeeMinor: order.agent_id ? feeMinor : 0, sellerBps: bps, commissionBps: Math.round(Number(order.platform_commission_pct) * 100) });
      const lines = [
        ...(a.buyerMinor > 0 ? [{ role: "buyer", payee_id: order.buyer_id, amount_minor: a.buyerMinor }] : []),
        ...(a.sellerMinor > 0 ? [{ role: "seller", payee_id: order.seller_id, amount_minor: a.sellerMinor }] : []),
        ...(a.agentMinor > 0 && order.agent_id ? [{ role: "agent", payee_id: order.agent_id, amount_minor: a.agentMinor }] : []),
        { role: "platform", payee_id: null, amount_minor: a.platformMinor },
      ];
      const { error } = await db.rpc("execute_settlement", { p_order_id: order.id, p_reason: "dispute_resolved", p_escrow_minor: escrowMinor, p_lines: lines, p_final_status: bps === 0 ? "REFUNDED" : "SETTLED" });
      if (error) return await fail("The payment could not be posted; nothing moved. It can be retried.");
      await issueDisputeReceipts(db, order, escrowMinor, a);
    } else if (ins.subject_type === "sourcing_request") {
      const { data: r } = await db.from("sourcing_requests").select("*").eq("id", ins.subject_id).single();
      if (!r) return await fail("Request not found.");
      if (r.status !== "DISPUTED") return await fail(`The request is ${r.status}; funds are not being held for a dispute.`);
      const a = allocateSourcingDispute({ escrowMinor: Number(r.escrow_minor), sourcerPercent: bps / 100 });
      const lines = [
        ...(a.sourcerMinor > 0 ? [{ from: `escrow:${r.id}`, to: `user_available:${r.sourcer_id}`, amount: a.sourcerMinor, currency: r.currency, type: "sourcer_service_fee", key: `dispute-task:${taskId}:sourcer`, sourcing: r.id }] : []),
        ...(a.clientMinor > 0 ? [{ from: `escrow:${r.id}`, to: `user_available:${r.client_id}`, amount: a.clientMinor, currency: r.currency, type: "refund", key: `dispute-task:${taskId}:client`, sourcing: r.id }] : []),
      ];
      const { error } = await db.rpc("ledger_post_batch", { p_transfers: lines });
      if (error) return await fail("The payment could not be posted; nothing moved. It can be retried.");
      await db.from("sourcing_requests").update({ status: bps === 0 ? "REFUNDED" : "CLOSED" }).eq("id", r.id);
      await issueSourcingRefundReceipts(db, r, Number(r.escrow_minor), a.sourcerMinor, a.clientMinor);
    } else return await fail("This kind of transaction cannot be settled automatically.");

    await db.rpc("dispute_task_finish", { p_task: taskId, p_ok: true, p_ref: `task:${taskId}`, p_reason: null });
    await db.from("audit_log").insert({ actor_user_id: callerId, action: "DISPUTE_TASK_EXECUTED", entity_type: "dispute_execution_task", entity_id: taskId, metadata: { dispute_id: task.dispute_id } });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
