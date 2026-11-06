import { describe, it, expect } from "vitest";
import { clearDraftsWithPrefix, draftKey, readDraft, writeDraft, DRAFT_TTL_MS, type DraftStore } from "../lib/draftStorage";

function memory(): DraftStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k), key: (i) => [...data.keys()][i] ?? null, get length() { return data.size; } };
}
const T = 1_000_000;

describe("saved drafts", () => {
  it("keeps what was typed and brings it back", () => {
    const s = memory(), k = draftKey("u1", "order.item");
    writeDraft(s, k, "50 bags of cement", "", T);
    expect(readDraft(s, k, "", T + 1000)).toBe("50 bags of cement");
  });
  it("keeps drafts apart per account", () => {
    const s = memory();
    writeDraft(s, draftKey("u1", "deal.item"), "mine", "", T);
    expect(readDraft(s, draftKey("u2", "deal.item"), "", T)).toBe("");
  });
  it("saves nothing for an untouched form, and forgets a draft that was cleared back to its start", () => {
    const s = memory(), k = draftKey("u1", "order.qty");
    writeDraft(s, k, 1, 1, T); expect(s.data.size).toBe(0);
    writeDraft(s, k, 5, 1, T); expect(s.data.size).toBe(1);
    writeDraft(s, k, 1, 1, T); expect(s.data.size).toBe(0);
  });
  it("lets a draft expire after a week", () => {
    const s = memory(), k = draftKey("u1", "order.item");
    writeDraft(s, k, "old", "", T);
    expect(readDraft(s, k, "", T + DRAFT_TTL_MS - 1)).toBe("old");
    expect(readDraft(s, k, "", T + DRAFT_TTL_MS + 1)).toBe("");
    expect(s.data.size).toBe(0);
  });
  it("survives corrupt data and a blocked store", () => {
    const s = memory(); s.setItem("k", "{not json");
    expect(readDraft(s, "k", "fallback")).toBe("fallback");
    const blocked = { ...memory(), setItem: () => { throw new Error("quota"); } } as DraftStore;
    expect(() => writeDraft(blocked, "k", "x", "")).not.toThrow();
  });
  it("clears one form's drafts, or all of them, without touching anything else", () => {
    const s = memory();
    writeDraft(s, draftKey("u1", "order.item"), "a", "", T); writeDraft(s, draftKey("u1", "order.qty"), 3, 1, T); writeDraft(s, draftKey("u1", "deal.item"), "b", "", T);
    s.setItem("theme", "dark");
    clearDraftsWithPrefix(s, draftKey("u1", "order."));
    expect([...s.data.keys()].sort()).toEqual([draftKey("u1", "deal.item"), "theme"].sort());
    clearDraftsWithPrefix(s, "tes:draft:");
    expect([...s.data.keys()]).toEqual(["theme"]);
  });
});
