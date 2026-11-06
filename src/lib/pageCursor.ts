/**
 * Keyset paging: "the next rows after this one" in a list sorted newest first (created_at, then id to break ties).
 * Unlike page numbers, it stays correct when new rows arrive while someone is scrolling, and the database answers it from an index.
 * Pure, so it is tested without a database.
 */
export interface Cursor { createdAt: string; id: string }
export const PAGE_SIZE = 50;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}(?::?\d{2})?)$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCursor(c: unknown): c is Cursor {
  return !!c && typeof c === "object" && TIMESTAMP.test((c as Cursor).createdAt) && UUID.test((c as Cursor).id);
}

/** The PostgREST `or` filter for rows strictly after the cursor. The cursor is checked first, so nothing odd can be spliced into the filter. */
export function afterCursorFilter(c: Cursor): string {
  if (!isCursor(c)) throw new Error("Invalid page cursor.");
  return `created_at.lt.${c.createdAt},and(created_at.eq.${c.createdAt},id.lt.${c.id})`;
}

/** Ask for one row more than the page size: if it comes back there is a next page, and it is dropped from this one. */
export function splitPage<T extends { id: string; createdAt: string }>(rows: T[], size = PAGE_SIZE): { rows: T[]; next: Cursor | null } {
  if (rows.length <= size) return { rows, next: null };
  const page = rows.slice(0, size); const last = page[page.length - 1]!;
  return { rows: page, next: { createdAt: last.createdAt, id: last.id } };
}
