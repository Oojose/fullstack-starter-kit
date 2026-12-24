/** Validate scheduled invocations against the Vault-backed CRON_SECRET RPC. Never log the secret. */
export async function isValidCronRequest(req: Request, db: { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> }): Promise<boolean> {
  const secret = req.headers.get("x-cron-secret") ?? "";
  if (!secret) return false;
  const { data, error } = await db.rpc("verify_cron_secret", { p_secret: secret });
  return !error && data === true;
}
