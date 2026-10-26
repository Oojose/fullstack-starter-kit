import { serviceClient } from "./client.ts";

/** Every important transition creates an order_events row + an audit_log row + notifications
 *  for the counterparty (§7, §14). One helper so no command forgets a step. */
export async function recordOrderTransition(opts: {
  orderId: string; actorUserId: string | null; /* null = system (scheduler) */ eventType: string;
  fromStatus: string | null; toStatus: string | null;
  notify: { userId: string; title: string; body: string }[];
}) {
  const db = serviceClient();

  await db.from("order_events").insert({
    order_id: opts.orderId, actor_user_id: opts.actorUserId, event_type: opts.eventType,
    from_status: opts.fromStatus, to_status: opts.toStatus,
  });

  await db.from("audit_log").insert({
    actor_user_id: opts.actorUserId, action: opts.eventType, entity_type: "order", entity_id: opts.orderId,
    before_state: { status: opts.fromStatus }, after_state: { status: opts.toStatus },
  });

  if (opts.notify.length > 0) {
    await db.from("notifications").insert(
      opts.notify.map((n) => ({ user_id: n.userId, event_type: opts.eventType.toLowerCase(), title: n.title, body: n.body, related_order_id: opts.orderId }))
    );
  }
}
