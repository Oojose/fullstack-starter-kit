import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import { loadPrefs as loadDemoPrefs, savePrefs as saveDemoPrefs, DEFAULT_PREFS, type NotificationPrefs } from "@/lib/notification-prefs";
import type { NotificationChannel, NotificationEventType } from "@/types/domain";

/**
 * §22: preferences move out of localStorage in production, into `notification_preferences`
 * (one row per user × event_type). Demo mode keeps the existing localStorage helper as its
 * backing store — same shape, so NotificationsPage doesn't need to know which mode it's in.
 */
export const notificationPrefsRepository = {
  async load(): Promise<NotificationPrefs> {
    if (!isProductionMode) return loadDemoPrefs();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Not signed in.", "auth");
    const { data, error } = await supabase.from("notification_preferences").select("*").eq("user_id", auth.user.id);
    if (error) throw new RepositoryError(error.message, "network");
    const prefs: NotificationPrefs = { ...DEFAULT_PREFS };
    for (const row of data ?? []) {
      const channels: NotificationChannel[] = [];
      if (row.in_app) channels.push("in_app");
      if (row.whatsapp) channels.push("whatsapp");
      if (row.telegram) channels.push("telegram");
      if (row.email) channels.push("email");
      prefs[row.event_type as NotificationEventType] = channels;
    }
    return prefs;
  },

  async setEvent(eventType: NotificationEventType, channels: NotificationChannel[]): Promise<void> {
    if (!isProductionMode) {
      const current = loadDemoPrefs();
      saveDemoPrefs({ ...current, [eventType]: channels });
      return;
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Not signed in.", "auth");
    const { error } = await supabase.from("notification_preferences").upsert({
      user_id: auth.user.id, event_type: eventType,
      in_app: channels.includes("in_app"), whatsapp: channels.includes("whatsapp"),
      telegram: channels.includes("telegram"), email: channels.includes("email"),
    }, { onConflict: "user_id,event_type" });
    if (error) throw new RepositoryError(error.message, "network");
  },
};
