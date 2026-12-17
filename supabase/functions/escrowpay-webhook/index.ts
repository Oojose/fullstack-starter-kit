import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { handleWebhook } from "../_shared/escrowpayWebhook.ts";

const alertOperators = async (db: ReturnType<typeof createClient<any>>, eventId: string, alertType: string) => {
  const { error } = await db.from("marketplace_provider_webhook_alerts").insert({ webhook_event_id: eventId, alert_type: alertType });
  if (error?.code === "23505") return;
  if (error) { console.error("escrowpay webhook: operator alert could not be recorded"); return; }
  const { data: admins } = await db.from("profiles").select("id").eq("is_platform_admin", true);
  if (admins?.length) await db.from("notifications").insert(admins.map((admin) => ({
    user_id: admin.id, event_type: "escrowpay_webhook_alert",
    title: "EscrowPay webhook needs attention",
    body: "A verified provider event could not be dispatched immediately. Review the provider event inbox and reconciliation status.",
  })));
};

/** Deploy with JWT verification OFF: EscrowPay cannot send a Supabase JWT. Trust comes only from the HMAC signature. */
Deno.serve((req) =>
  handleWebhook(req, {
    secrets: [Deno.env.get("ESCROWPAY_WEBHOOK_SECRET") ?? "", Deno.env.get("ESCROWPAY_WEBHOOK_SECRET_PREVIOUS") ?? ""],
    nowSeconds: () => Math.floor(Date.now() / 1000),
    record: async (row) => {
      const url = Deno.env.get("SUPABASE_URL")!;
      const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const db = createClient(url, service);
      const { error: insertError } = await db.from("marketplace_provider_webhook_events").insert(row);
      const duplicate = insertError?.code === "23505";
      if (insertError && !duplicate) throw new Error("insert failed");

      // Run the processor synchronously after durable storage. The scheduled invocation remains the recovery path.
      const dispatch = await fetch(url + "/functions/v1/release-expired-inspections", {
        method: "POST",
        headers: { Authorization: "Bearer " + service, apikey: service, "Content-Type": "application/json" },
        body: JSON.stringify({ source: "escrowpay_webhook" }),
      });
      if (!dispatch.ok) {
        const { data: event } = await db.from("marketplace_provider_webhook_events")
          .select("id").eq("provider_name", "escrowpay").eq("provider_event_id", row.provider_event_id).maybeSingle();
        if (event?.id) await alertOperators(db, event.id, "immediate_dispatch_failed");
        throw new Error("immediate processor dispatch failed");
      }
      return duplicate ? "duplicate" : "stored";
    },
  })
);
