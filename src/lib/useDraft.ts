import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useRole } from "@/app/RoleContext";
import { clearDraftsWithPrefix, draftKey, readDraft, writeDraft, DRAFT_PREFIX } from "@/lib/draftStorage";

const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };

/**
 * A `useState` that remembers itself. `name` is like "order.item"; drafts are kept per signed-in account. Saved half a second after the last keystroke, restored when the
 * screen opens again, and cleared with `useClearDrafts` once the form has been submitted. `enabled: false` (for example when a link pre-fills the form) turns it off.
 */
export function useDraftState<T>(name: string, initial: T, enabled = true): [T, Dispatch<SetStateAction<T>>] {
  const { userId } = useRole();
  const key = enabled && userId ? draftKey(userId, name) : null;
  const [value, setValue] = useState<T>(() => { const s = key && store(); return s && key ? readDraft(s, key, initial) : initial; });
  useEffect(() => {
    const s = store();
    if (!key || !s) return;
    const t = setTimeout(() => writeDraft(s, key, value, initial), 500);
    return () => clearTimeout(t);
    // `initial` is a constant for the life of the form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value]);
  return [value, setValue];
}

/** Forget every draft whose name starts with `scope` (e.g. "order."): call it when the form was submitted. */
export function useClearDrafts(scope: string): () => void {
  const { userId } = useRole();
  return useCallback(() => { const s = store(); if (s && userId) clearDraftsWithPrefix(s, draftKey(userId, scope)); }, [userId, scope]);
}

/** Wipe every saved draft on this device (signing out on purpose on a shared phone). A session that merely expired keeps them, so the person can sign in and carry on. */
export function clearAllDrafts(): void { const s = store(); if (s) clearDraftsWithPrefix(s, DRAFT_PREFIX); }
