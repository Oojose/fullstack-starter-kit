import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("EscrowPay marketplace payment migration", () => {
  const edge = read("supabase/functions/escrowpay-marketplace/index.ts");
  const client = read("supabase/functions/_shared/escrowpayClient.ts");
  const scheduler = read("supabase/functions/release-expired-inspections/index.ts");
  const fundingSync = read("supabase/functions/_shared/escrowpayFundingSync.ts");
  const fundingHold = read("supabase/functions/_shared/escrowpayFundingHold.ts");
  const multiPayee = read("supabase/functions/_shared/escrowpayMultiPayee.ts");
  const webhookEnvMigration = read("supabase/migrations/20261224120000_scope_escrowpay_webhooks_by_environment.sql");
  const receipt = read("supabase/functions/confirm-delivery/index.ts");

  it("processes signed webhooks inline and records deduplicated operator alerts", () => {
    const receiver = read("supabase/functions/escrowpay-webhook/index.ts");
    expect(receiver).not.toContain('/functions/v1/release-expired-inspections');
    expect(receiver).toContain("return duplicate ? \"duplicate\" : \"stored\";");
    expect(scheduler).toContain("marketplace_provider_webhook_events");
    expect(scheduler).toContain("isServiceRoleBearer");
    expect(scheduler).toContain("retry_exhausted");
    expect(scheduler).toContain("alertOperators(db, event.id");
  });

  it("uses provider credential context as the sandbox gate instead of assuming a key prefix", () => {
    expect(client).toContain("data.environment !== expectedEnvironment");
    expect(edge).toContain("ESCROWPAY_SECRET_KEY");
    expect(edge).toContain("providerEnvironment");
    expect(scheduler).toContain("providerEnvironment");
    expect(scheduler).toContain('.eq("provider_environment", providerEnvironment)');
    expect(scheduler).not.toContain("ep_test_sk_");
  });

  it("pins every transaction to the test credential book and explicit manual provider controls", () => {
    expect(client).toContain("credential-context");
    expect(client).not.toContain("apiKey.startsWith");
    expect(client).toContain('"/credential-context"');
    expect(edge).toContain('payout_preference: "manual"');
    expect(edge).toContain('release_policy: "manual_only"');
    expect(edge).toContain('refund_policy: "manual_only"');
  });

  it("checks the provider's current funded balance and administrative holds before money movement", () => {
    expect(edge).toContain('const allowedStatuses = releaseOperation ? ["funded", "partially_released"] : ["funded", "partially_refunded"]');
    expect(edge).toContain("tx.compliance_hold === true");
    expect(edge).toContain("provider_balance_unverified");
    expect(edge).toContain('source: "escrow_held"');
  });

  it("serializes release and refund operations with an atomic per-order lock", () => {
    expect(edge).toContain('db.rpc("claim_marketplace_provider_operation_lock"');
    expect(edge).toContain('db.rpc("release_marketplace_provider_operation_lock"');
    const migration = read("supabase/migrations/20261217115239_atomic_escrowpay_operation_lock.sql");
    expect(migration).toContain("provider_operation_lock_id");
    expect(migration).toContain("revoke all on function public.claim_marketplace_provider_operation_lock");
    expect(migration).toContain("to service_role");
  });

  it("uses an idempotent operation journal and verifies releases/refunds with a fresh provider read", () => {
    expect(edge).toContain("marketplace_provider_operations");
    expect(edge).toContain("baseline_released_minor");
    expect(edge).toContain("baseline_refunded_minor");
    expect(edge).toContain("await ep.transaction(payment.provider_transaction_id)");
    expect(edge).toContain('action === "system_release"');
    expect(edge).toContain('action === "system_refund"');
    expect(edge).toContain("requireServiceRole(req");
    expect(edge).toContain("requireMfa(req");
  });

  it("runs automatic release only through the provider path after the inspection deadline", () => {
    expect(scheduler).toContain("ESCROWPAY_AUTOMATIC_RELEASE_ENABLED");
    expect(scheduler).toContain('action: "system_release"');
    expect(scheduler).toContain('eq("status", "DELIVERED_PENDING_REVIEW")');
    expect(scheduler).toContain("marketplace_provider_webhook_events");
    expect(scheduler).toContain("marketplace_provider_operations");
    expect(scheduler).toContain("stuckPaymentsChecked");
    expect(scheduler).toContain("stuckOperationsChecked");
    expect(scheduler).toContain("reconciliation_runs");
    expect(scheduler).toContain("baseline_released_minor");
    expect(scheduler).toContain("baseline_refunded_minor");
  });

  it("routes buyer receipt confirmation to the provider and never the internal TES wallet settlement", () => {
    expect(receipt).toContain("functions/v1/escrowpay-marketplace");
    expect(receipt).toContain('action: "release"');
    expect(receipt).toContain('eq("provider_name", "escrowpay")');
    expect(receipt).toContain('eq("payment_model", "escrowpay_marketplace")');
    expect(receipt).not.toContain("ledger_post");
    expect(receipt).not.toContain("execute_settlement(");
  });

  it("does not let a delivery transporter trigger provider settlement reconciliation", () => {
    const sourcingEdge = read("supabase/functions/escrowpay-sourcing/index.ts");
    const pages = read("src/features/sourcing/pages.tsx");
    expect(sourcingEdge).toContain("[request.client_id, request.sourcer_id].includes(userId)");
    expect(sourcingEdge).not.toContain("[request.client_id, request.sourcer_id, request.transporter_id].includes(userId)");
    expect(pages).toContain("{!isAssignedTransporter && <Button variant=\"secondary\" loading={reconcilePayments.isPending}");
  });

  it("does not expose raw sourcing request rows or negotiation data to transporters", () => {
    const migration = read("supabase/migrations/20261222010000_sourcing_escrowpay_provider_payments.sql");
    const repository = read("src/lib/repositories/sourcing.ts");
    const pages = read("src/features/sourcing/pages.tsx");
    expect(migration).not.toContain("create policy sourcing_requests_transporter_delivery_select");
    expect(migration).toContain("create or replace function public.list_transporter_sourcing_requests()");
    expect(migration).toContain("create or replace function public.get_transporter_sourcing_request(p_request uuid)");
    expect(migration).toContain("'budget_minor', 0");
    expect(migration).toContain("'delivery_destination', case when");
    expect(repository).toContain('db.rpc("list_transporter_sourcing_requests")');
    expect(repository).toContain('db.rpc("get_transporter_sourcing_request"');
    expect(pages).toContain("{!isAssignedTransporter && quotes.length > 0 && (");
    expect(pages).toContain("{!isAssignedTransporter && r.actualGoodsMinor != null && (");
  });

  it("does not recalculate commission during provider dispute settlement", () => {
    const dispute = read("supabase/functions/resolve-dispute/index.ts");
    const adminPages = read("src/features/admin/pages.tsx");
    expect(dispute).toContain("provider_metadata");
    expect(dispute).toContain("provider_transaction_id");
    expect(dispute).not.toContain("platform_commission_pct");
    expect(dispute).not.toContain("commissionBps");
    expect(adminPages).toContain("Partial order splits are intentionally unavailable until provider sandbox verification.");
    expect(adminPages).not.toContain("Legacy orders without either locked commission field retain the historical 5% rule.");
  });

  it("gates delivery-fee checkout on an accepted transporter and complete buyer agreement", () => {
    const controls = read("src/features/orders/ContractControls.tsx");
    const panel = read("src/features/transporters/TransporterPayoutPanel.tsx");
    expect(controls).toContain("const transporterReady = Boolean(order.agentId) && transporterAgreed");
    expect(controls).toContain("Both parties must agree to the selected transporter before payment can begin.");
    const ordersRepository = read("src/lib/repositories/orders.ts");
    expect(ordersRepository).toContain('action: "create_delivery_fee_checkout"');
    expect(panel).toContain("status: payment.status");
    expect(panel).toContain("providerFundingFeeDeductedAmount: payment.providerFundingFeeDeductedAmount");
  });

  it("serializes sourcing quote creation, transporter selection and EscrowPay checkout approval", () => {
    const sourcingEdge = read("supabase/functions/escrowpay-sourcing/index.ts");
    const quoteEdge = read("supabase/functions/submit-sourcing-quote/index.ts");
    const migration = read("supabase/migrations/20261222010000_sourcing_escrowpay_provider_payments.sql");
    expect(sourcingEdge).toContain('db.rpc("claim_sourcing_quote_for_payment"');
    expect(quoteEdge).toContain('db.rpc("submit_sourcing_quote_atomic"');
    expect(migration).toContain("where id = p_request_id for update");
    expect(migration).toContain("where request_id = p_request_id order by version desc limit 1");
    expect(migration).toContain("create unique index if not exists sourcing_quote_responses_quote_responder_uidx");
    expect(migration).toContain("where id = p_request for update");
    expect(migration).toContain("Transporter assignment is locked once payment checkout begins.");
  });

  it("allows transporter assignment after main payee checkout but blocks reassignment after a delivery-fee payment exists", () => {
    const selection = read("supabase/functions/select-delivery-agent/index.ts");
    expect(selection).toContain('.contains("provider_metadata", { payee_role: "delivery_agent" })');
    expect(selection).not.toContain('.eq("payment_model", "escrowpay_marketplace").maybeSingle()');
    expect(selection).toContain("A separate EscrowPay transporter-fee transaction already exists");
    expect(selection).toContain("providerDeliveryPaymentError");
    const buyerAgreement = read("supabase/functions/agree-delivery-agent/index.ts");
    expect(buyerAgreement).toContain('.contains("provider_metadata", { payee_role: "delivery_agent" })');
    expect(buyerAgreement).toContain("providerDeliveryPaymentError");
  });

  it("does not create a legacy payment row before the EscrowPay checkout is created", () => {
    const createOrder = read("supabase/functions/create-order/index.ts");
    expect(createOrder).not.toContain('from("payments").insert');
    expect(createOrder).toContain('status: "SUBMITTED"');
  });

  it("keeps release/refund execution behind explicit sandbox verification flags", () => {
    expect(edge).toContain('Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true"');
    expect(edge).toContain('Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true"');
  });

  it("locks order dispute outcomes to immutable full refund or full seller release decisions", () => {
    const dispute = read("supabase/functions/resolve-dispute/index.ts");
    const adminPages = read("src/features/admin/pages.tsx");
    expect(dispute).toContain("sellerPercent !== 0 && sellerPercent !== 100");
    expect(dispute).toContain("marketplace_resolution_seller_percent");
    expect(dispute).toContain("ESCROWPAY_DISPUTE_DECISION_RECORDED");
    expect(dispute).toContain('body: JSON.stringify({ action: "reconcile", transactionId: payment.provider_transaction_id })');
    expect(dispute).toContain('const action = shouldRefundPayment(payment) ? "refund" : "admin_release"');
    expect(dispute).toContain("const deliveryCompleted = Boolean(order.delivered_at || order.receipt_confirmed_at)");
    expect(dispute).toContain('requireMfa(req, db, adminId, "always")');
    expect(dispute).toContain("approved_for_provider_refund");
    expect(adminPages).toContain("Refund buyer");
    expect(adminPages).toContain("Release seller");
    expect(adminPages).toContain("Partial order splits are intentionally unavailable until provider sandbox verification.");
    const orderResolveForm = adminPages.slice(adminPages.indexOf("function ResolveForm("), adminPages.indexOf("function SourcingResolveForm("));
    expect(orderResolveForm).not.toContain('type="range"');
  });

  it("revalidates payout ownership before release but refunds only to the original payer", () => {
    expect(edge).toContain("payout.user_id) !== participantUserId");
    expect(edge).toContain("payout.payout_eligible !== true");
    expect(edge).toContain("The saved payee payout destination is no longer verified and eligible for release.");
    expect(edge).toContain('beneficiary_party_id: String(savedPaymentMetadata.payee_party_id ?? "")');
    expect(edge).toContain('provider_settlement_status: allRefunded ? "settled" : "pending"');
    expect(edge).toContain('["approved_for_provider_refund", "provider_pending", "provider_failed", "refunded"]');
  });

  it("does not display synthetic transporter accounts in the production admin workspace", () => {
    const adminPages = read("src/features/admin/pages.tsx");
    expect(adminPages).toContain("No sample or seeded transporter accounts are shown in this workspace.");
    expect(adminPages).not.toContain("Reliable veteran");
    expect(adminPages).not.toContain("Brand-new transporter");
  });

  it("blocks all historical provider payments from internal settlement and dispute tasks", () => {
    const settle = read("supabase/functions/_shared/settleOrder.ts");
    expect(settle).toContain("p.provider_name === \"paystack\"");
    expect(settle).toContain("p.provider_name === \"escrowpay\"");
    const disputeTask = read("supabase/functions/execute-dispute-task/index.ts");
    expect(disputeTask).toContain("p.provider_name === \"paystack\"");
    expect(disputeTask).toContain("p.provider_name === \"escrowpay\"");
  });
  it("does not infer identity or bank name-match from generic verification status", () => {
    expect(edge).toContain("identityNameMatches(profile.display_name, providerName)");
    expect(edge).toContain("verification_details");
    expect(edge).toContain("const nameMatch = checked.account_name_match === true || checked.name_match === true");
    expect(edge).toContain("account_name_match: nameMatch");
    expect(edge).toContain("payout?.account_name_match === true");
    expect(edge).toContain("payout.account_name_match !== true");
    expect(edge).toContain("payout.payout_eligible");
  });
  it("keeps compliance-held manual reconciliations in funding review", () => {
    expect(edge).toContain("isEscrowPayFundingHold");
    expect(edge).toContain("paymentStatus: payment.status");
    expect(fundingHold).toContain("orderRiskState");
    expect(fundingHold).toContain("flags.some");
    expect(edge).toContain("const fundingReview = hold ||");
    expect(edge).toContain("provider_compliance_hold: hold");
    expect(edge).toContain("status: hold || fundingReview ? \"funding_review\"");
  });

  it("never unlocks an unknown release/refund outcome", () => {
    expect(edge).toContain("status: definiteRejection ? \"failed\" : \"unknown\"");
    expect(edge).toContain("unlockOperation = definiteRejection && !failureJournalError");
    expect(edge).toContain("if (unlockOperation)");
    expect(scheduler).toContain("providerOutcomeKnown");
    expect(scheduler).toContain('["succeeded", "completed", "released", "refunded"]');
    expect(edge).toContain("Release amount is calculated from the provider-confirmed held balance");
    expect(edge).toContain("const amountMinor = availableMinor;");
  });

  it("uses strict payee-aware fee-payer reconciliation in the scheduled worker", () => {
    expect(fundingSync).toContain("buildOrderPaymentPlan");
    expect(scheduler).toContain("syncOrderProviderStatus");
    expect(scheduler).toContain("syncDeliveryFeePaidAt");
    expect(fundingSync).toContain("providerFeePayer: String(record(row.provider_metadata).fee_payer ?? \"\")");
    expect(fundingSync).toContain('eq("payment_model", "escrowpay_delivery_fee")');
    expect(fundingSync).toContain("deliveryAgentId: String(order.agent_id");
    expect(multiPayee).toContain("matches.length === 1");
    expect(fundingSync).toContain('eq("provider_environment", providerEnvironment)');
    expect(fundingSync).toContain("if (rowsError || orderError) throw");
    expect(fundingSync).toContain("if (error) throw new Error(\"Could not load delivery-fee payees");
  });

  it("isolates webhook deduplication and processing by configured environment", () => {
    const receiver = read("supabase/functions/escrowpay-webhook/index.ts");
    expect(receiver).toContain("provider_environment: providerEnvironment");
    expect(scheduler).toContain('.eq("provider_environment", providerEnvironment)');
    expect(webhookEnvMigration).toContain("unique (provider_name, provider_environment, provider_event_id)");
    expect(webhookEnvMigration).toContain("provider_environment text not null default 'test'");
  });

  it("checks bounded provider calls and decouples webhook acknowledgement from processing", () => {
    expect(client).toContain("AbortSignal.timeout(15_000)");
    expect(scheduler).toContain("AbortSignal.timeout(15_000)");
    const receiver = read("supabase/functions/escrowpay-webhook/index.ts");
    expect(receiver).not.toContain("/functions/v1/release-expired-inspections");
    expect(receiver).toContain("return duplicate ? \"duplicate\" : \"stored\";");
  });

  it("hard-disables Paystack provider configuration", () => {
    const provider = read("supabase/functions/_shared/paymentProvider.ts");
    expect(provider).toContain("return null;");
  });
});
