import { QueryClient } from "@tanstack/react-query";
import { shouldRetry } from "@/lib/queryRetry";

/**
 * One shared cache for the whole app.
 *  - staleTime 15 s: moving between screens re-uses what was just loaded instead of asking the server again; older data is refreshed in the background. Short on purpose: orders and money change under you.
 *  - gcTime 10 min: going "back" within that time shows the screen immediately.
 *  - Mutations are never retried automatically: a payment or order must not be sent twice because of a flaky connection.
 * Screens that need live data (an order being tracked, a wallet) set their own shorter staleTime or refetchInterval.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 15_000, gcTime: 10 * 60_000, retry: shouldRetry, refetchOnWindowFocus: true },
      mutations: { retry: false },
    },
  });
}
