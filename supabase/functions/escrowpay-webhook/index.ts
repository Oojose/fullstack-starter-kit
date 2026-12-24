import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { handleWebhook } from "../_shared/escrowpayWebhook.ts";
import { getEscrowPayEnvironment } from "../_shared/escrowpayEnvironment.ts";

const providerEnvironment = getEscrowPayEnvironment(Deno.env.get("ESCROWPAY_ENV"));

/** Deploy with JWT verification OFF: EscrowPay cannot send a Supabase JWT. Trust comes only from the HMAC signature. */
Deno.serve((req) =>
  handleWebhook(req, {
    secrets: [Deno.env.get("ESCROWPAY_WEBHOOK_SECRET") ?? "", Deno.env.get("ESCROWPAY_WEBHOOK_SECRET_PREVIOUS") ?? ""],
    nowSeconds: () => Math.floor(Date.now() / 1000),
    record: async (row) => {
      const url = Deno.env.get("SUPABASE_URL")!;
      const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const db = createClient(url, service);
      const { error: insertError } = await db.from("marketplace_provider_webhook_events").insert({ ...row, provider_environment: providerEnvironment });
      const duplicate = insertError?.code === "23505";
      if (insertError && !duplicate) throw new Error("insert failed");

      // Acknowledge only after durable insert/deduplication. The cron worker claims
      // received events independently, so webhook latency never depends on provider calls.
      return duplicate ? "duplicate" : "stored";
    },
  })
);
