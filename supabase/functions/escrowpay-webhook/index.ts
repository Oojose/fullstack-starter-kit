import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { handleWebhook } from "../_shared/escrowpayWebhook.ts";

/** Deploy with JWT verification OFF: EscrowPay cannot send a Supabase JWT. Trust comes only from the HMAC signature. */
Deno.serve((req) =>
  handleWebhook(req, {
    secrets: [Deno.env.get("ESCROWPAY_WEBHOOK_SECRET") ?? "", Deno.env.get("ESCROWPAY_WEBHOOK_SECRET_PREVIOUS") ?? ""],
    nowSeconds: () => Math.floor(Date.now() / 1000),
    record: async (row) => {
      const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { error } = await db.from("marketplace_provider_webhook_events").insert(row);
      if (!error) {
        // Dispatch the existing authenticated processor immediately; the minute cron remains the durable fallback.
        const { error: dispatchError } = await db.rpc("invoke_edge_cron", {
          p_slug: "release-expired-inspections", p_auth_mode: "cron_secret",
        });
        if (dispatchError) console.error("escrowpay webhook: immediate processor dispatch failed");
        return "stored";
      }
      if (error.code === "23505") return "duplicate";
      throw new Error("insert failed");
    },
  })
);
