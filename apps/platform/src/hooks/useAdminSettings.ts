import { useEffect, useMemo } from "react";
import { ApiError } from "@/api/client";
import {
  rememberAdminStartPage,
  type AdminPreferences,
  type AdminSettingsView,
  type NotificationSettings,
} from "@/services/adminSettingsApi";
import { FieldError } from "@/services/adminStudentsApi";
import { useAccountPreferences, useSavePreferences } from "./useAccountSettings";
import { useNotificationPreferences, useSaveNotificationPreferences } from "./useNotifications";

/**
 * The signed-in Admin's settings, shared by the settings page and the shell — all stored on the
 * server: notification preferences (NotificationService) and the general / display preferences
 * (account preferences).
 *
 * Stage 1.3.5: `enabled` lets the Admin shell wait until its guard has confirmed an Admin session (a session
 * restored in a new tab may belong to another portal, whose preferences have a different shape).
 */
export function useAdminSettings(enabled = true) {
  const prefs = useNotificationPreferences<NotificationSettings>(enabled);
  const account = useAccountPreferences<AdminPreferences>(enabled);
  const data = useMemo<AdminSettingsView | undefined>(() => {
    if (!prefs.data || !account.data) return undefined;
    return {
      settings: { ...account.data.preferences, notifications: prefs.data.preferences },
      savedAt: {
        general: account.data.savedAt.general ?? null,
        display: account.data.savedAt.display ?? null,
        notifications: null,
      },
      emailDelivery: prefs.data.emailDelivery,
    };
  }, [prefs.data, account.data]);
  const startPage = account.data?.preferences?.general?.landingPage;
  useEffect(() => {
    if (startPage) rememberAdminStartPage(startPage);
  }, [startPage]);
  return {
    data,
    loading: prefs.loading || account.loading,
    error: prefs.error || account.error,
    refetch: () => {
      prefs.refetch();
      account.refetch();
    },
  };
}

type Saveable = "general" | "display" | "notifications";
type SaveValue<K extends Saveable> = K extends "notifications"
  ? NotificationSettings
  : AdminPreferences[Exclude<K, "notifications">];

/** Server field errors land on the same field as the form's own checks. */
function asFieldError(e: unknown): never {
  if (e instanceof ApiError && e.firstField) {
    const [field, message] = e.firstField;
    throw new FieldError(field.split(".")[0] === "channels" ? "digest" : field, message);
  }
  throw e;
}

export function useSettingsMutations() {
  const savePrefs = useSaveNotificationPreferences();
  const savePreferences = useSavePreferences<AdminPreferences>();
  return useMemo(
    () => ({
      save: async <K extends Saveable>(section: K, value: SaveValue<K>) => {
        try {
          if (section === "notifications") await savePrefs(value as NotificationSettings);
          else {
            const saved = await savePreferences(
              section as keyof AdminPreferences,
              value as AdminPreferences[keyof AdminPreferences],
            );
            rememberAdminStartPage(saved.preferences.general.landingPage);
          }
        } catch (e) {
          asFieldError(e);
        }
      },
    }),
    [savePrefs, savePreferences],
  );
}
