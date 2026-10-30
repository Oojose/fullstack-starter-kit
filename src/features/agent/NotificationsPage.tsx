import { useEffect, useState } from "react";
import { MessageCircle, Send, Smartphone } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { clsx } from "clsx";
import { DEFAULT_PREFS, type NotificationPrefs } from "@/lib/notification-prefs";
import { notificationPrefsRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import type { NotificationChannel, NotificationEventType } from "@/types/domain";

const EVENT_LABEL: Record<NotificationEventType, string> = {
  new_lead: "New lead assigned to you",
  order_status_change: "Order status changes",
  payment_settled: "Payment settled",
  delivery_exception: "Delivery exception",
  dispute_opened: "Dispute opened",
  message_from_counterparty: "Message from buyer or seller",
};

const CHANNEL_META: Record<NotificationChannel, { label: string; icon: typeof Send }> = {
  in_app: { label: "In app", icon: Smartphone },
  whatsapp: { label: "WhatsApp", icon: MessageCircle },
  telegram: { label: "Telegram", icon: Send },
  email: { label: "Email", icon: Smartphone },
};

const TOGGLEABLE: NotificationChannel[] = ["in_app", "whatsapp", "telegram"];

/**
 * §9 / §20: TES is the source of truth; WhatsApp and Telegram are delivery surfaces the
 * person opts into per event type. Every alert on either channel deep-links back to TES.
 */
/** Per-event channel routing. Used on its own page and inside Settings. */
export function NotificationPreferences({ withHeading = true }: { withHeading?: boolean }) {
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    notificationPrefsRepository.load().then(setPrefs).catch(() => pushToast("error", "Couldn't load notification preferences.")).finally(() => setLoading(false));
  }, []);

  function toggle(event: NotificationEventType, channel: NotificationChannel) {
    const current = prefs[event];
    const next = current.includes(channel) ? current.filter((c) => c !== channel) : [...current, channel];
    setPrefs({ ...prefs, [event]: next }); // optimistic
    notificationPrefsRepository.setEvent(event, next).catch(() => pushToast("error", "Couldn't save that change — reverting."));
  }

  if (loading) return <div className="max-w-2xl space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>;

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        {withHeading ? <h1>Notifications</h1> : <h2>Notifications</h2>}
        <p className="text-[13px] text-body">Choose where each type of alert reaches you. Every alert links back to the full detail in TES — sensitive actions never happen inside the chat.</p>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-left text-[13.5px]">
          <thead className="border-b border-border text-meta uppercase text-body">
            <tr>
              <th className="px-4 py-2.5 font-medium">Event</th>
              {TOGGLEABLE.map((c) => (
                <th key={c} className="px-3 py-2.5 text-center font-medium">{CHANNEL_META[c].label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(EVENT_LABEL) as NotificationEventType[]).map((event) => (
              <tr key={event} className="border-b border-border last:border-0">
                <td className="px-4 py-3">{EVENT_LABEL[event]}</td>
                {TOGGLEABLE.map((channel) => {
                  const on = prefs[event].includes(channel);
                  const Icon = CHANNEL_META[channel].icon;
                  return (
                    <td key={channel} className="px-3 py-3 text-center">
                      <button
                        aria-pressed={on}
                        aria-label={`${on ? "Disable" : "Enable"} ${CHANNEL_META[channel].label} for ${EVENT_LABEL[event]}`}
                        onClick={() => toggle(event, channel)}
                        className={clsx(
                          "inline-flex h-8 w-8 items-center justify-center rounded-control border transition-colors duration-local",
                          on ? "border-primary/30 bg-primary-subtle text-primary" : "border-border text-body/40 hover:bg-canvas"
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="text-[12.5px] text-body">WhatsApp and Telegram need to be connected first — see Settings → Channels.</p>
    </div>
  );
}

export function AgentNotificationsPage() { return <NotificationPreferences />; }
