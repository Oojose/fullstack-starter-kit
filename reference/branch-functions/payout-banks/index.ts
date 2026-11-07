import { getCallerId, jsonResponse, errorResponse } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { providerConfig, listBanks } from "../_shared/paymentProvider.ts";

let cache: { at: number; banks: { name: string; code: string }[] } | null = null;
/** The provider's list of banks (name + code), so a payout account is tied to a real bank and not a typed name. Cached 6 hours. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    await getCallerId(req);
    const cfg = providerConfig();
    if (!cfg) return jsonResponse({ banks: [], reason: "Banks aren't available yet." });   // the list is public provider data; deposits (account validation) and payouts both need it
    if (!cache || Date.now() - cache.at > 6 * 3_600_000) cache = { at: Date.now(), banks: await listBanks(cfg) };
    return jsonResponse({ banks: cache.banks });
  } catch (e) { return errorResponse(e); }
});
