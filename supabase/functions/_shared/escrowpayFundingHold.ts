const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function isEscrowPayFundingHold(input: {
  paymentStatus?: unknown;
  paymentMetadata?: unknown;
  orderRiskState?: unknown;
  providerStatus?: unknown;
  providerMetadata?: unknown;
}): boolean {
  const paymentMetadata = record(input.paymentMetadata);
  const providerMetadata = record(input.providerMetadata);
  const statuses = ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"];
  const flags = ["compliance_hold", "provider_compliance_hold", "administrative_hold", "admin_hold", "hold_active", "funding_review"];
  return String(input.paymentStatus ?? "").toLowerCase() === "funding_review"
    || String(input.orderRiskState ?? "").toLowerCase() === "at_risk"
    || statuses.includes(String(input.providerStatus ?? "").toLowerCase())
    || flags.some((flag) => paymentMetadata[flag] === true || providerMetadata[flag] === true);
}
