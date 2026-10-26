import { useState } from "react";
import { useNavigate } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, CheckCheck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { notificationsRepository, type AppNotification } from "@/lib/repositories";
import { useRealtimeNotifications } from "@/lib/realtime/hooks";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";

const EVENT_TONE: Record<string, "danger" | "warning" | "info"> = {
  dispute: "danger", dispute_opened: "danger", delivery_exception: "warning", compliance: "warning",
};

export function InboxPage() {
  const { role } = useRole();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["notifications"], queryFn: () => notificationsRepository.list() });
  useRealtimeNotifications();

  const refresh = () => qc.invalidateQueries({ queryKey: ["notifications"] });
  const markOne = useMutation({ mutationFn: (id: string) => notificationsRepository.markRead(id), onSuccess: refresh });
  const markAll = useMutation({ mutationFn: (ids: string[]) => notificationsRepository.markAllRead(ids), onSuccess: refresh });

  if (isLoading) return <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>;
  if (isError) return <ErrorState message="Inbox couldn't load." onRetry={() => refetch()} />;

  const unread = (data ?? []).filter((n) => !n.readAt);
  const shown = unreadOnly ? unread : data ?? [];

  /** One tap: mark read AND land on the thing the notification is about. */
  const open = (n: AppNotification) => {
    if (!n.readAt) markOne.mutate(n.id);
    if (n.relatedOrderId) navigate(`/${routeBase(role)}/orders/${n.relatedOrderId}`);
    else if (n.relatedDealId && role === "agent") navigate(`/transporter/deals/${n.relatedDealId}`);
  };
  const hasTarget = (n: AppNotification) => Boolean(n.relatedOrderId || (n.relatedDealId && role === "agent"));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>Inbox{unread.length > 0 && <span className="ml-2 align-middle text-[13px] font-medium text-primary">{unread.length} unread</span>}</h1>
        <div className="flex gap-2">
          <Button variant="secondary" aria-pressed={unreadOnly} onClick={() => setUnreadOnly((v) => !v)}>{unreadOnly ? "Show all" : "Unread only"}</Button>
          <Button variant="secondary" disabled={unread.length === 0} loading={markAll.isPending} onClick={() => markAll.mutate(unread.map((n) => n.id))}>
            <CheckCheck className="h-4 w-4" aria-hidden />Mark all read
          </Button>
        </div>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={Inbox} title={unreadOnly ? "You're all caught up" : "Inbox is clear"}
          description={unreadOnly ? "No unread items." : "Approvals, disputes and compliance items will land here."}
          actionLabel={unreadOnly ? "Show all" : undefined} onAction={unreadOnly ? () => setUnreadOnly(false) : undefined} />
      ) : (
        <ul className="space-y-2">
          {shown.map((n) => (
            <li key={n.id}>
              <button onClick={() => open(n)} className="block w-full text-left" aria-label={`${n.title}${n.readAt ? "" : " (unread)"}`}>
                <Card className={`flex items-start gap-3 transition-colors hover:bg-canvas ${n.readAt ? "opacity-70" : ""}`}>
                  <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-primary"}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <StatusBadge tone={EVENT_TONE[n.eventType] ?? "info"}>{n.eventType.replace(/_/g, " ")}</StatusBadge>
                    <p className="mt-1.5 text-[13.5px] font-medium">{n.title}</p>
                    <p className="text-[13px] text-body">{n.body}</p>
                  </div>
                  {hasTarget(n) && <span className="shrink-0 self-center text-[12.5px] font-medium text-primary">View →</span>}
                </Card>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
