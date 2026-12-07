import { useState } from "react";
import { useLocation, useNavigate } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, CheckCheck, MessageCircle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { notificationsRepository, conversationsRepository, type AppNotification } from "@/lib/repositories";
import { useRealtimeConversationList } from "@/lib/realtime/hooks";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";
import { CommunicationTimeline } from "@/features/communication/CommunicationTimeline";
import { notificationTarget, dayLabel } from "./target";
import { InAppNotice } from "@/components/ui/InAppNotice";

const EVENT_TONE: Record<string, "danger" | "warning" | "info"> = {
  dispute: "danger", dispute_opened: "danger", delivery_exception: "warning", compliance: "warning",
};

export function InboxPage() {
  const { role, userId } = useRole();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["notifications"], queryFn: () => notificationsRepository.list() });
  const { data: conversations = [], isLoading: conversationsLoading, isError: conversationsError, refetch: refetchConversations } = useQuery({ queryKey: ["conversations"], queryFn: () => conversationsRepository.list() });
  // AppShell already owns the user-scoped notifications subscription for every route.
  // Keep only the conversation-list subscriptions here to avoid joining the same
  // notifications channel twice when the Inbox mounts.
  useRealtimeConversationList();

  const refresh = () => qc.invalidateQueries({ queryKey: ["notifications"] });
  const markOne = useMutation({ mutationFn: (id: string) => notificationsRepository.markRead(id), onSuccess: refresh });
  const markAll = useMutation({ mutationFn: (ids: string[]) => notificationsRepository.markAllRead(ids), onSuccess: refresh });

  if (isLoading && conversationsLoading) return <SkeletonRows />;
  if (!role) return null;

  const unread = (data ?? []).filter((n) => !n.readAt);
  const shown = unreadOnly ? unread : data ?? [];
  const visibleConversations = unreadOnly ? conversations.filter((conversation) => conversation.unread) : conversations;

  const openConversation = (id: string) => navigate("/" + routeBase(role) + "/inbox/" + id);

  /** One tap: mark read AND land on the thing the notification is about. */
  const open = (n: AppNotification) => {
    if (!n.readAt) markOne.mutate(n.id);
    const to = notificationTarget(n, role);
    if (to) navigate(to);
  };
  const groups = ["Today", "Yesterday", "This week", "Earlier"].map((g) => ({ g, items: shown.filter((n) => dayLabel(n.createdAt) === g) })).filter((x) => x.items.length > 0);

  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="YOUR UPDATES" title={<>Inbox{unread.length > 0 && <span className="ml-2 align-middle text-[12px] font-semibold text-primary" aria-live="polite">{unread.length} unread</span>}</>} description="Approvals, order changes and important account updates—all connected to the work they belong to.">
        <Button variant="secondary" aria-pressed={unreadOnly} onClick={() => setUnreadOnly((v) => !v)}>{unreadOnly ? "Show all" : "Unread only"}</Button>
        <Button variant="secondary" disabled={unread.length === 0} loading={markAll.isPending} onClick={() => markAll.mutate(unread.map((n) => n.id))}>
          <CheckCheck className="h-4 w-4" aria-hidden />Mark all read
        </Button>
      </ScreenHeader>
      <InAppNotice compact />
      {conversationsError && <ErrorState message="Your conversations could not load. Try again." onRetry={() => refetchConversations()} />}
      {visibleConversations.length > 0 && (
        <section className="space-y-2" aria-labelledby="inbox-messages">
          <h2 id="inbox-messages" className="text-[13px] font-semibold uppercase tracking-wide text-body">Messages</h2>
          <ul className="space-y-2">
            {visibleConversations.map((conversation) => (
              <li key={conversation.id}>
                <button type="button" onClick={() => openConversation(conversation.id)} className="block w-full rounded-card text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                  <Card className={"flex items-start gap-3 transition-colors hover:bg-canvas " + (conversation.unread ? "border-primary/40" : "")}>
                    <span className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-primary-subtle text-primary"><MessageCircle className="h-4 w-4" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-semibold">{conversation.subject ?? (conversation.orderId ? "Order conversation" : conversation.dealId ? "Deal conversation" : "Conversation")}</p>
                      <p className="mt-0.5 truncate text-[13px] text-body">{conversation.lastMessageBody ? (conversation.lastMessageSenderId === userId ? "You: " : "") + conversation.lastMessageBody : "No messages yet. Start the conversation."}</p>
                      {conversation.lastMessageAt && <p className="mt-1 text-[12px] text-body"><time dateTime={conversation.lastMessageAt}>{new Date(conversation.lastMessageAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time></p>}
                    </div>
                    {conversation.unread && <StatusBadge tone="info">New</StatusBadge>}
                  </Card>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {isError ? <ErrorState message="Your updates could not load. Your conversations are still available." onRetry={() => refetch()} /> : shown.length === 0 && visibleConversations.length > 0 ? <p className="text-[13px] text-body">No new account updates.</p> : shown.length === 0 ? (

        <EmptyState icon={Inbox} title={unreadOnly ? "You're all caught up" : "Inbox is clear"}
          description={unreadOnly ? "No unread items." : "Approvals, disputes and compliance items will land here."}
          actionLabel={unreadOnly ? "Show all" : undefined} onAction={unreadOnly ? () => setUnreadOnly(false) : undefined} />
      ) : (
        <div className="space-y-5">
          {groups.map(({ g, items }) => (
            <section key={g} aria-labelledby={`inbox-${g.replace(/\s/g, "")}`}>
              <h2 id={`inbox-${g.replace(/\s/g, "")}`} className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-body">{g}</h2>
              <ul className="space-y-2">
                {items.map((n) => (
                  <li key={n.id}>
                    <button onClick={() => open(n)} className="block w-full rounded-card text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                      <Card className={`flex items-start gap-3 transition-colors hover:bg-canvas ${n.readAt ? "" : "border-primary/40"}`}>
                        <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-primary"}`} aria-hidden />
                        <div className="min-w-0 flex-1">
                          {!n.readAt && <span className="sr-only">Unread. </span>}
                          <StatusBadge tone={EVENT_TONE[n.eventType] ?? "info"}>{n.eventType.replace(/_/g, " ")}</StatusBadge>
                          <p className={`mt-1.5 text-[13.5px] ${n.readAt ? "font-normal" : "font-semibold"}`}>{n.title}</p>
                          <p className="text-[13px] text-body">{n.body}</p>
                          <p className="mt-1 text-[12px] text-body"><time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time></p>
                        </div>
                        {notificationTarget(n, role) && <span className="shrink-0 self-center text-[12.5px] font-medium text-primary" aria-hidden>View →</span>}
                      </Card>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}


/** Open a conversation directly from the unified Messages inbox. RLS still verifies membership. */
export function ConversationPage() {
  const { role } = useRole();
  const location = useLocation();
  const navigate = useNavigate();
  const conversationId = location.pathname.split("/").filter(Boolean).pop() ?? "";
  const { data: conversation, isLoading, isError, refetch } = useQuery({
    queryKey: ["conversation", conversationId],
    queryFn: () => conversationsRepository.getById(conversationId),
    enabled: Boolean(conversationId),
  });
  useRealtimeConversationList();

  if (isLoading) return <SkeletonRows />;
  if (isError) return <ErrorState message="This conversation could not load." onRetry={() => refetch()} />;
  if (!role || !conversation) return <EmptyState icon={Inbox} title="Conversation unavailable" description="It may have been removed, or you may no longer be a participant." />;

  return (
    <div className="space-y-4">
      <ScreenHeader eyebrow="MESSAGES" title={conversation.subject ?? "Conversation"} description="Keep your decisions and updates in one place.">
        <Button variant="secondary" onClick={() => navigate("/" + routeBase(role) + "/inbox")}>Back to inbox</Button>
      </ScreenHeader>
      <CommunicationTimeline conversationId={conversationId} />
    </div>
  );
}
