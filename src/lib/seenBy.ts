/** What an author sees under their own dispute statement. Pure. Ticks follow the same colours as chat: grey one tick = sent, green two = someone else has opened it. */
import type { TickState } from "@/lib/ticks";

/** Who has opened a message or statement, as shown to its author. */
export interface SeenBy { userId: string; name: string }

export function seenSummary(authorId: string, seenBy: SeenBy[]): { tick: TickState; text: string } {
  const others = seenBy.filter((s) => s.userId !== authorId);
  if (others.length === 0) return { tick: "sent", text: "Not seen yet" };
  return { tick: "read", text: `Seen by ${others.map((s) => s.name).join(", ")}` };
}

/** True when someone else wrote a statement that this person has not yet opened, i.e. there is a read to record. */
export function hasUnseenByMe(entries: { authorId: string; seenBy: SeenBy[] }[], myId: string | null): boolean {
  return !!myId && entries.some((e) => e.authorId !== myId && !e.seenBy.some((s) => s.userId === myId));
}
