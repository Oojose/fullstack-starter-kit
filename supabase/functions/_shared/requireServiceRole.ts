/** Pure bearer check shared with tests. Never logs or reveals either token. */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ (y[i] ?? 0);
  return diff === 0;
}

export function isServiceRoleBearer(req: Request, serviceRoleKey: string | undefined): boolean {
  return Boolean(serviceRoleKey) && timingSafeEqual(`Bearer ${serviceRoleKey}`, req.headers.get("Authorization") ?? "");
}
