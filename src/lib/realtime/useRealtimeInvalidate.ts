import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

/**
 * §24: scoped, not global. Each call subscribes to ONE table filtered to rows the current user
 * can see (RLS still applies to realtime payloads), and just invalidates the matching React
 * Query key rather than hand-patching cache state — avoids the duplicate-event/duplicate-UI
 * problem the spec calls out, since TanStack Query dedupes refetches itself.
 * No-ops when Supabase isn't configured.
 */
export function useRealtimeInvalidate(opts: { table: string; filter?: string; queryKey: unknown[]; additionalQueryKeys?: unknown[][] }) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel(`rt:${opts.table}:${opts.filter ?? "all"}`)
      .on("postgres_changes", { event: "*", schema: "public", table: opts.table, filter: opts.filter }, () => {
        for (const queryKey of [opts.queryKey, ...(opts.additionalQueryKeys ?? [])]) qc.invalidateQueries({ queryKey });
      })
      .subscribe();
    return () => { supabase!.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.table, opts.filter, JSON.stringify([opts.queryKey, opts.additionalQueryKeys])]);
}
