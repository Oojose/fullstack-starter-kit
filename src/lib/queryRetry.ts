import { RepositoryError } from "@/lib/repositories/errors";

/** Retry only what could succeed next time: a dropped connection or a server hiccup. A refusal (signed out, not allowed, invalid, a business rule) will not change on retry. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  return !(error instanceof RepositoryError) || error.kind === "network";
}
