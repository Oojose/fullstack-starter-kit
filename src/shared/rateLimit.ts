import { HttpError } from "./client.ts";
// deno-lint-ignore no-explicit-any
type Db = any;
/** Throws 429 when the caller has used up their allowance for this bucket. The DB function does the sliding-window count atomically. */
export async function enforceRateLimit(db: Db, userId: string, bucket: string, rule: { limit: number; windowMs: number }, what: string) {
  const { data, error } = await db.rpc("rate_limit_hit", { p_user: userId, p_bucket: bucket, p_limit: rule.limit, p_window_seconds: Math.round(rule.windowMs / 1000) });
  if (error) throw new HttpError(500, "Could not check the request limit.");
  if (Number(data) > 0) throw new HttpError(429, `You're ${what} too fast. Try again in ${Number(data)} seconds.`);
}
