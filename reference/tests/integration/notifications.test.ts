import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { HAS_TEST_PROJECT } from "./_env";
import { createUser, cleanup, service, type TestUser } from "./_helpers";

describe.skipIf(!HAS_TEST_PROJECT)("notifications (§33 NOTIFICATIONS, §46)", () => {
  let u: TestUser;
  beforeAll(async () => { u = await createUser("buyer"); });
  afterAll(cleanup);
  const notify = async (event: string) => (await service().from("notifications").insert({ user_id: u.id, event_type: event, title: "IT", body: "x" }).select("id").single()).data!.id as string;
  const deliveries = async (id: string) => (await service().from("notification_deliveries").select("channel, status").eq("notification_id", id)).data ?? [];

  it("a user only reads their own notifications", async () => {
    const other = await createUser("buyer"); await notify("payment_settled");
    expect((await other.client.from("notifications").select("id")).data).toHaveLength(0);
    expect(((await u.client.from("notifications").select("id")).data ?? []).length).toBeGreaterThan(0);
  });
  it("no preference row → no WhatsApp/Telegram delivery is queued", async () => { expect(await deliveries(await notify("deal_update"))).toHaveLength(0); });
  it("enabled but not connected → nothing is queued (no fake 'sent')", async () => {
    await service().from("notification_preferences").upsert({ user_id: u.id, event_type: "order_status_change", telegram: true });
    expect(await deliveries(await notify("order_status_change"))).toHaveLength(0);
  });
  it("enabled AND connected → exactly one queued delivery for that channel only", async () => {
    await service().from("channel_connections").insert({ user_id: u.id, channel: "telegram", external_chat_id: "999", status: "connected" });
    const d = await deliveries(await notify("order_status_change"));
    expect(d).toEqual([{ channel: "telegram", status: "queued" }]);
  });
  it("a disconnected channel stops queueing", async () => {
    await service().from("channel_connections").update({ status: "disconnected" }).eq("user_id", u.id).eq("channel", "telegram");
    expect(await deliveries(await notify("order_status_change"))).toHaveLength(0);
  });
});
