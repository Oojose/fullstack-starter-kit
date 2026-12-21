import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { MessageCircle, Send as TelegramIcon, Smartphone, MonitorSmartphone, Clock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { InAppNotice } from "@/components/ui/InAppNotice";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { conversationsRepository, messagesRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { useRealtimeMessages } from "@/lib/realtime/hooks";
import { useRole } from "@/app/RoleContext";
import { MessageTicks } from "@/components/ui/MessageTicks";
import { tickState } from "@/lib/ticks";
import { usePendingMessages, useQueuedSend } from "@/lib/useOutbox";

const CHANNEL_ICON = { in_app: MonitorSmartphone, whatsapp: MessageCircle, telegram: TelegramIcon, email: Smartphone, system: MonitorSmartphone } as const;
const CHANNEL_LABEL = { in_app: "TES", whatsapp: "WhatsApp", telegram: "Telegram", email: "Email", system: "System" } as const;

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/**
 * §16: one unified timeline. Every message shows who sent it and which channel it actually
 * arrived through — WhatsApp and Telegram messages appear inline with TES messages, never in
 * a separate "WhatsApp history" view, because there is only one conversation.
 */
type Props = { conversationId: string; orderId?: never; dealId?: never } | { orderId: string; dealId?: never } | { dealId: string; orderId?: never };

export function CommunicationTimeline(props: Props) {
  const qc = useQueryClient();
  const { userId } = useRole();
  const [draft, setDraft] = useState("");
  const scopeKey = "conversationId" in props ? ["conversation", props.conversationId] : props.orderId ? ["order", props.orderId] : ["deal", props.dealId];

  const { data: conversation, isLoading: loadingConv, isError: conversationError, refetch: refetchConversation } = useQuery({
    queryKey: ["conversation-for", ...scopeKey],
    queryFn: () => ("conversationId" in props ? conversationsRepository.getById(props.conversationId) : props.orderId ? conversationsRepository.getForOrder(props.orderId) : conversationsRepository.getForDeal(props.dealId!)),
  });
  const { data: messages, isLoading: loadingMsgs, isError: messagesError, refetch: refetchMessages } = useQuery({
    queryKey: ["messages", conversation?.id], queryFn: () => messagesRepository.list(conversation!.id),
    enabled: Boolean(conversation),
  });
  useRealtimeMessages(conversation?.id);

  // Looking at the conversation = reading it. Runs again when something new arrives while it is open, and when the tab becomes visible again.
  const unreadForMe = (messages ?? []).some((m) => m.senderId !== userId && m.sender !== "System" && !m.readAt);
  useEffect(() => {
    if (!conversation || !unreadForMe) return;
    const markIfVisible = () => { if (document.visibilityState === "visible") messagesRepository.markRead(conversation.id).catch(() => { /* ticks are a courtesy */ }); };
    markIfVisible();
    document.addEventListener("visibilitychange", markIfVisible);
    return () => document.removeEventListener("visibilitychange", markIfVisible);
  }, [conversation?.id, unreadForMe]);

  const queuedSend = useQueuedSend("order-message", conversation?.id);
  const pending = usePendingMessages("order-message", conversation?.id);
  const send = useMutation({
    mutationFn: () => queuedSend(draft),
    onSuccess: (result) => { setDraft(""); qc.invalidateQueries({ queryKey: ["messages", conversation?.id] }); if (result === "queued") pushToast("info", "No signal. Your message will be sent when you're back online."); },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (loadingConv || loadingMsgs) return <Skeleton className="h-40" />;
  if (conversationError) return <ErrorState message="The conversation could not be loaded. Your messages have not been changed." onRetry={() => void refetchConversation()} />;
  if (!conversation) return null; // no conversation yet for this order — nothing to show
  if (messagesError) return <ErrorState message="Messages could not be loaded. Try again before sending another update." onRetry={() => void refetchMessages()} />;

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">{conversation.orderId ? "ORDER CONVERSATION" : conversation.dealId ? "DEAL CONVERSATION" : "CONVERSATION"}</p><h2 className="mt-1 !text-[17px] !tracking-tight">Messages</h2><p className="mt-0.5 text-[12px] text-body">{conversation.subject ?? "Keep your decisions and updates in one place."}</p></div><MessageCircle className="h-5 w-5 text-primary" aria-hidden /></div>
      <InAppNotice compact />
      <div className="max-h-[min(62vh,560px)] space-y-3 overflow-y-auto rounded-2xl border border-border/75 bg-canvas/55 p-3.5 pr-2 sm:p-4">
        {(messages ?? []).map((m) => {
          const Icon = CHANNEL_ICON[m.channel];
          const isSystem = m.channel === "system";
          return (
            <div key={m.id} className={isSystem ? "text-center" : ""}>
              {isSystem ? (
                <p className="text-[12px] text-body">{m.body} · {formatTime(m.createdAt)}</p>
              ) : (
                <div className="flex items-start gap-2">
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-body" />
                  <div>
                    <p className="text-[12.5px] font-medium">{m.sender} <span className="font-normal text-body">· {CHANNEL_LABEL[m.channel]} · {formatTime(m.createdAt)}</span></p>
                    <p className="text-[13.5px]">{m.body} <MessageTicks state={tickState({ sentByMe: !!userId && m.senderId === userId, deliveredAt: m.deliveredAt, readAt: m.readAt, failedAt: m.failedAt })} /></p>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {pending.items.map((p) => (
          <div key={p.id} className="flex items-start gap-2 opacity-80" role="status">
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-body" aria-hidden />
            <div>
              <p className="text-[12.5px] font-medium">You <span className="font-normal text-body">· Waiting to send</span> <button type="button" onClick={() => pending.cancel(p.id)} className="ml-1 font-normal text-primary hover:underline">Cancel</button></p>
              <p className="text-[13.5px]">{p.body}</p>
            </div>
          </div>
        ))}
        {(!messages || messages.length === 0) && pending.items.length === 0 && <p className="text-[13px] text-body">No messages yet.</p>}
      </div>
      <div className="flex gap-2 border-t border-border pt-3">
        <input
          value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message the other party in TES…"
          aria-label="Message to the other party" maxLength={2000} enterKeyHint="send"
          className="flex-1 rounded-control border border-border px-3 py-2 text-[13.5px]"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && draft.trim() && !send.isPending) send.mutate(); }}
        />
        <Button loading={send.isPending} disabled={!draft.trim()} onClick={() => send.mutate()}>Send</Button>
      </div>
    </Card>
  );
}
