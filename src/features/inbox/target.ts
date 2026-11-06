import { notificationTarget as targetForRole, type NotifLike, type RoleKey } from "@/shared/notificationTarget";
export { type NotifLike, type RoleKey };
export function notificationTarget(notification: NotifLike, role: RoleKey | null): string | null {
  return role ? targetForRole(notification, role) : null;
}

/** "Today", "Yesterday", or a date — used to group the list. `now` is injectable for tests. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return "Earlier";
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "This week";
  return "Earlier";
}
