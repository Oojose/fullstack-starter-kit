import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRole } from "@/app/RoleContext";
import { messagesRepository, sourcingRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { discard, flushOutbox, pendingFor, sendOrQueue, subscribeOutbox, type OutboxStore, type Senders } from "./outbox";
import type { OutboxItem, OutboxKind } from "./outboxRules";

const browserStore = (): OutboxStore | null => { try { return window.localStorage; } catch { return null; } };
const online = () => typeof navigator === "undefined" || navigator.onLine !== false;

/** How each kind of queued message is sent. The idempotency key is the queue item's id, so a retry after an unclear failure cannot post it twice. */
const SENDERS: Senders = {
  "order-message": (conversationId, body, key) => messagesRepository.send(conversationId, body, key),
  "sourcing-message": (requestId, body, key) => sourcingRepository.sendMessage(requestId, body, key),
};

/** Mounted once in the app shell: sends queued messages when the connection returns, when the tab comes back, and every 15 seconds. */
export function useOutboxFlusher() {
  const { userId } = useRole();
  const qc = useQueryClient();
  const running = useRef(false);
  useEffect(() => {
    const store = browserStore();
    if (!userId || !store) return;
    const flush = async () => {
      if (running.current) return;
      running.current = true;
      try {
        const r = await flushOutbox(store, userId, SENDERS, online());
        if (r.sent.length) { qc.invalidateQueries({ queryKey: ["messages"] }); qc.invalidateQueries({ queryKey: ["sourcing-messages"] }); }
        for (const d of r.dropped) pushToast("error", `A message wasn't sent: “${d.item.body.slice(0, 40)}${d.item.body.length > 40 ? "…" : ""}”. ${d.reason}`);
      } finally { running.current = false; }
    };
    flush();
    const onVisible = () => { if (document.visibilityState === "visible") flush(); };
    window.addEventListener("online", flush); document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(flush, 15_000);
    return () => { window.removeEventListener("online", flush); document.removeEventListener("visibilitychange", onVisible); window.clearInterval(timer); };
  }, [userId, qc]);
}

/** Send a chat message, or keep it for later when there is no signal. Resolves "queued" when it is waiting on this device. */
export function useQueuedSend(kind: OutboxKind, target: string | undefined) {
  const { userId } = useRole();
  return useCallback(async (body: string): Promise<"sent" | "queued"> => {
    if (!target) throw new Error("This conversation isn't ready yet.");
    const store = browserStore();
    if (!userId || !store) { await SENDERS[kind](target, body, crypto.randomUUID()); return "sent"; }
    return sendOrQueue(store, online(), { userId, kind, target, body }, SENDERS[kind]);
  }, [kind, target, userId]);
}

/** Messages written here that have not gone yet, with a way to cancel one. Updates as the queue changes (and when another tab changes it). */
export function usePendingMessages(kind: OutboxKind, target: string | undefined) {
  const { userId } = useRole();
  const read = useCallback((): OutboxItem[] => { const store = browserStore(); return userId && store && target ? pendingFor(store, userId, kind, target) : []; }, [userId, kind, target]);
  const [items, setItems] = useState<OutboxItem[]>(read);
  useEffect(() => {
    const update = () => setItems(read());
    update();
    window.addEventListener("storage", update);
    const off = subscribeOutbox(update);
    return () => { window.removeEventListener("storage", update); off(); };
  }, [read]);
  const cancel = useCallback((id: string) => { const store = browserStore(); if (userId && store) discard(store, userId, id); }, [userId]);
  return { items, cancel };
}
