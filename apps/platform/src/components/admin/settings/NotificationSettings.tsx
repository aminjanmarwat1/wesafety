import { useEffect, useState } from "react";
import { BellRing, Mail, MoonStar, Monitor } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { useSettingsMutations } from "@/hooks/useAdminSettings";
import {
  SETTINGS_DEFAULTS,
  type NotificationCategory,
  type NotificationSettings,
} from "@/services/adminSettingsApi";
import type { SectionProps } from "./PersonalSettings";
import { SaveBar, SelectControl, SettingRow, SettingsCard, ToggleRow } from "./SettingsBits";
import { NOTIFICATION_CATEGORIES } from "./settingsMeta";
import { useSettingsForm } from "./useSettingsForm";
import { notificationAudioSupported } from "@/lib/notificationAudio";
import { currentRole } from "@/lib/portalAuth";

type Channel = "inApp" | "email";

export function NotificationsSection({ view, onDirtyChange }: SectionProps) {
  const { save } = useSettingsMutations();
  const f = useSettingsForm<NotificationSettings>({
    saved: view.settings.notifications,
    idPrefix: "set-notif",
    onSave: (v) => save("notifications", v),
    successMessage: "Notification settings saved.",
    onDirtyChange,
  });
  const d = f.draft;
  const mandatoryReviewAlerts = currentRole() === "superAdmin";
  // Detected after mount so server and first client render match.
  const [audioSupported, setAudioSupported] = useState<boolean | null>(null);
  useEffect(() => setAudioSupported(notificationAudioSupported(window)), []);

  function setChannel(key: NotificationCategory, channel: Channel, on: boolean) {
    f.setDraft((x) => ({
      ...x,
      channels: { ...x.channels, [key]: { ...x.channels[key], [channel]: on } },
    }));
    f.setErrors((e) => ({ ...e, digest: undefined }));
  }

  const emailCount = Object.values(d.channels).filter((c) => c.email).length;

  return (
    <div className="space-y-5">
      <SettingsCard
        id="notif-channels"
        icon={<BellRing className="size-4" />}
        title="What you're notified about"
        description="Choose where each kind of notification reaches you."
        flush={false}
      >
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <caption className="sr-only">Notification channels by category</caption>
            <thead className="bg-surface/70 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">
                  Category
                </th>
                <th scope="col" className="w-20 px-2 py-2.5 text-center font-medium sm:w-28">
                  <span className="inline-flex items-center gap-1">
                    <Monitor className="hidden size-3.5 sm:block" />
                    In-app
                  </span>
                </th>
                <th scope="col" className="w-20 px-2 py-2.5 text-center font-medium sm:w-28">
                  <span className="inline-flex items-center gap-1">
                    <Mail className="hidden size-3.5 sm:block" />
                    Email
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {NOTIFICATION_CATEGORIES.map((c) => {
                const locked = c.key === "system";
                return (
                  <tr key={c.key}>
                    <th scope="row" className="px-4 py-3 text-left font-normal">
                      <span className="block font-medium">{c.label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {c.description}
                        {locked ? " In-app security alerts are always on." : ""}
                      </span>
                    </th>
                    {(["inApp", "email"] as const).map((channel) => (
                      <td key={channel} className="px-2 py-3 text-center">
                        <Switch
                          id={`set-notif-${c.key}-${channel}`}
                          aria-label={`${c.label} — ${channel === "inApp" ? "in-app" : "email"}`}
                          checked={
                            locked && channel === "inApp" ? true : d.channels[c.key][channel]
                          }
                          disabled={locked && channel === "inApp"}
                          onCheckedChange={(on) => setChannel(c.key, channel, on)}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {view.emailDelivery ? (
            <>
              Emails go to <span className="font-medium text-foreground">your sign-in address</span>
              .
            </>
          ) : (
            <>
              <span className="font-medium text-foreground">
                Optional notification emails are unavailable
              </span>
              . Your email choices are saved. Security and account messages follow the platform's
              separate delivery policy; in-app notifications continue.
            </>
          )}
        </p>
      </SettingsCard>

      <SettingsCard
        id="notif-digest"
        icon={<Mail className="size-4" />}
        title="Email digest"
        description={
          emailCount
            ? `Choose delivery for your ${emailCount} enabled email ${emailCount === 1 ? "category" : "categories"}. Security and account emails stay immediate.`
            : "Turn on email for a category above to get notification emails."
        }
      >
        <SettingRow
          id="set-notif-digest"
          label="Frequency"
          description="Daily at your chosen PKT time, or weekly on Monday. A running mail scheduler is required; empty summaries are not sent."
          error={f.errors["digest"]}
        >
          <SelectControl
            id="set-notif-digest"
            value={d.digest}
            error={f.errors["digest"]}
            options={[
              { value: "off", label: "Send each email" },
              { value: "daily", label: "Daily summary" },
              { value: "weekly", label: "Weekly summary" },
            ]}
            onChange={(value) => f.set("digest", value)}
          />
        </SettingRow>
        {d.digest !== "off" && (
          <SettingRow
            id="set-notif-digestTime"
            label="Summary time (PKT)"
            error={f.errors["digestTime"]}
          >
            <Input
              id="set-notif-digestTime"
              type="time"
              value={d.digestTime}
              onChange={(event) => f.set("digestTime", event.target.value)}
            />
          </SettingRow>
        )}
      </SettingsCard>

      <SettingsCard
        id="notif-quiet"
        icon={<MoonStar className="size-4" />}
        title="Quiet hours"
        description="Defer optional notification email during this PKT interval. In-app alerts and security/account emails stay immediate. The end time is outside the quiet interval."
      >
        <ToggleRow
          id="set-notif-quietHours"
          label="Pause optional email during quiet hours"
          description="An overnight interval wraps midnight. Start and end must differ."
          checked={d.quietHours}
          onChange={(value) => f.set("quietHours", value)}
        />
        {d.quietHours && (
          <>
            <SettingRow
              id="set-notif-quietFrom"
              label="Quiet hours start (PKT)"
              error={f.errors["quietFrom"]}
            >
              <Input
                id="set-notif-quietFrom"
                type="time"
                value={d.quietFrom}
                onChange={(event) => f.set("quietFrom", event.target.value)}
              />
            </SettingRow>
            <SettingRow
              id="set-notif-quietTo"
              label="Quiet hours end (PKT)"
              error={f.errors["quietTo"]}
            >
              <Input
                id="set-notif-quietTo"
                type="time"
                value={d.quietTo}
                onChange={(event) => f.set("quietTo", event.target.value)}
              />
            </SettingRow>
          </>
        )}
      </SettingsCard>

      <SettingsCard
        id="notif-other"
        icon={<BellRing className="size-4" />}
        title="Alerts"
        description="Extra ways to stay on top of things."
      >
        <ToggleRow
          id="set-notif-escalations"
          label={
            mandatoryReviewAlerts
              ? "Super Admin critical review alerts"
              : "Tell me when my operation needs Super Admin review"
          }
          description={
            mandatoryReviewAlerts
              ? "Reconciliation, shortfall and rule-conflict alerts are mandatory. Optional email delivery remains separately configurable."
              : "Personal notices for reconciliation, reversal shortfalls and rule conflicts from your operations. This does not confirm review or delivery."
          }
          checked={mandatoryReviewAlerts || d.escalations}
          disabled={mandatoryReviewAlerts}
          onChange={(value) => f.set("escalations", value)}
        />
        <ToggleRow
          id="set-notif-showBadge"
          label="Show the unread count on the bell"
          checked={d.showBadge}
          onChange={(v) => f.set("showBadge", v)}
        />
        <ToggleRow
          id="set-notif-sound"
          label="Play a sound for new notifications"
          description={
            audioSupported === false
              ? "This browser can't play notification sounds."
              : "A short tone in an open, visible tab when a new unread notification arrives (checked every minute). Browsers allow sound only after you click or type on the page."
          }
          checked={audioSupported !== false && d.sound}
          disabled={audioSupported === false}
          onChange={(value) => f.set("sound", value)}
        />
      </SettingsCard>

      <SaveBar
        dirty={f.dirty}
        busy={f.busy}
        savedAt={view.savedAt.notifications}
        onSave={() => void f.save()}
        onCancel={f.cancel}
        onRestore={() => f.restore(SETTINGS_DEFAULTS.notifications)}
        canRestore={!f.isDefault(SETTINGS_DEFAULTS.notifications)}
      />
    </div>
  );
}
