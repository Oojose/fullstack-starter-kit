export type EscrowPayEnvironment = "test" | "live";

/** Explicit provider environment. Default remains test; invalid values fail closed. */
export function getEscrowPayEnvironment(value?: string | null): EscrowPayEnvironment {
  const configured = (value ?? (typeof Deno !== "undefined" ? Deno.env.get("ESCROWPAY_ENV") : null) ?? "test").trim().toLowerCase();
  if (configured !== "test" && configured !== "live") {
    throw new Error("ESCROWPAY_ENV must be explicitly set to 'test' or 'live'.");
  }
  return configured;
}
