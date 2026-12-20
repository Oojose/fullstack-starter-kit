/**
 * Retired generic verification callback.
 *
 * No external verification-provider adapter is configured for TES. EscrowPay
 * participant verification is handled through the authenticated marketplace
 * onboarding flow. Keep this endpoint closed until a documented provider
 * adapter, signature contract, and sandbox tests are approved.
 */
Deno.serve(() => new Response(JSON.stringify({
  error: "This verification callback is not enabled.",
  code: "endpoint_retired",
}), {
  status: 410,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
}));
