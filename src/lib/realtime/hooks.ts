import { useRole } from "@/app/RoleContext";
import { useRealtimeInvalidate } from "./useRealtimeInvalidate";

/** Priority realtime surfaces per §24: notifications, messages, order status, seller requests, deals. */
export function useRealtimeOrders() {
  const { userId } = useRole();
  useRealtimeInvalidate({ table: "orders", filter: userId ? `buyer_id=eq.${userId}` : undefined, queryKey: ["orders"] });
  useRealtimeInvalidate({ table: "orders", filter: userId ? `buyer_id=eq.${userId}` : undefined, queryKey: ["buyer-home"] });
  useRealtimeInvalidate({ table: "orders", filter: userId ? `seller_id=eq.${userId}` : undefined, queryKey: ["requests"] });
}
export function useRealtimeNotifications() {
  const { userId } = useRole();
  useRealtimeInvalidate({ table: "notifications", filter: userId ? `user_id=eq.${userId}` : undefined, queryKey: ["notifications"] });
}
export function useRealtimeMessages(conversationId: string | undefined) {
  useRealtimeInvalidate({ table: "messages", filter: conversationId ? `conversation_id=eq.${conversationId}` : undefined, queryKey: ["messages", conversationId] });
}
/** Conversation list changes when the message trigger updates last_message_at. */
export function useRealtimeConversationList() {
  useRealtimeInvalidate({ table: "conversations", queryKey: ["conversations"] });
  // Read/delivery receipts update messages without touching the conversation row.
  useRealtimeInvalidate({ table: "messages", queryKey: ["conversations"] });
}
export function useRealtimeDeals() {
  const { userId } = useRole();
  useRealtimeInvalidate({ table: "deals", filter: userId ? `agent_id=eq.${userId}` : undefined, queryKey: ["deals"] });
}

/** Sourcing request screens (§45): the request itself, its timeline, messages, verifications and the Sourcer's offers. RLS scopes every payload. */
export function useRealtimeSourcing(requestId?: string) {
  const { userId } = useRole();
  const rid = requestId ? `request_id=eq.${requestId}` : undefined;
  useRealtimeInvalidate({ table: "sourcing_requests", filter: requestId ? `id=eq.${requestId}` : undefined, queryKey: requestId ? ["sourcing", requestId] : ["sourcing"] });
  useRealtimeInvalidate({ table: "sourcing_events", filter: rid, queryKey: ["sourcing", requestId] });
  useRealtimeInvalidate({ table: "sourcing_verifications", filter: rid, queryKey: ["sourcing", requestId] });
  useRealtimeInvalidate({ table: "sourcing_messages", filter: rid, queryKey: ["sourcing-messages", requestId] });
  useRealtimeInvalidate({ table: "sourcing_offers", filter: userId ? `sourcer_id=eq.${userId}` : undefined, queryKey: ["sourcing"] });
}
/** An open dispute's evidence thread. */
export function useRealtimeDispute(subjectId: string | undefined, kind: "order" | "sourcing" = "order") {
  useRealtimeInvalidate({ table: "dispute_entries", filter: subjectId ? `${kind === "order" ? "order_id" : "sourcing_request_id"}=eq.${subjectId}` : undefined, queryKey: ["dispute-entries", subjectId] });
}
