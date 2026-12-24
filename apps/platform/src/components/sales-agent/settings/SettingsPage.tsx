import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, Briefcase, Globe, Monitor } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesMutations, useSalesProfile, useSalesSettings } from "@/hooks/useSalesAgentPortal";
import { errorMessage } from "@/api/client";
import { cn } from "@/lib/utils";
import { SalesFieldError } from "@/api/sales";
import {
  DEFAULT_SETTINGS,
  type SalesAgentSettings,
  type SettingsSection,
} from "@/services/salesAgentPortalApi";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import { focusById } from "../../admin/common/formUtils";
import {
  NotAvailable,
  SaveBar,
  SelectControl,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "../../admin/settings/SettingsBits";
import { ProfileSecurity } from "../profile/ProfileSecurity";
import { SETTINGS_SECTIONS, type SettingsTab } from "./settingsMeta";

/** Draft for one section: unsaved changes, save, cancel and restore defaults. */
function useSection<K extends SettingsSection>(
  section: K,
  saved: SalesAgentSettings[K],
  savedAt: string | null,
  onDirtyChange: (dirty: boolean) => void,
) {
  const { updateSettings } = useSalesMutations();
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  const [base, setBase] = useState(savedKey);
  const [busy, setBusy] = useState(false);
  if (savedKey !== base) {
    setBase(savedKey);
    setDraft(saved);
  }
  const dirty = JSON.stringify(draft) !== savedKey;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  const defaults = DEFAULT_SETTINGS[section];

  return {
    draft,
    set: <F extends keyof SalesAgentSettings[K]>(field: F, value: SalesAgentSettings[K][F]) =>
      setDraft((d) => ({ ...d, [field]: value })),
    bar: {
      dirty,
      busy,
      savedAt,
      canRestore: JSON.stringify(draft) !== JSON.stringify(defaults),
      onCancel: () => setDraft(saved),
      onRestore: () => setDraft(structuredClone(defaults)),
      onSave: async () => {
        setBusy(true);
        try {
          await updateSettings(section, draft);
          toast.success("Settings saved.");
        } catch (error) {
          if (error instanceof SalesFieldError) {
            toast.error(error.message);
            focusById(`set-${String(error.field)}`);
          } else toast.error(errorMessage(error, "Couldn't save your settings. Try again."));
        } finally {
          setBusy(false);
        }
      },
    },
  };
}

type Props = { settings: SalesAgentSettings; onDirtyChange: (dirty: boolean) => void };

function Bar(props: ReturnType<typeof useSection>["bar"]) {
  return <SaveBar {...props} onSave={() => void props.onSave()} />;
}

/** The portal runs in English, Pakistan time and PKR for every agent. */
function GeneralSection() {
  return (
    <div className="space-y-4">
      <SettingsCard
        id="general"
        icon={<Globe className="size-4" />}
        title="Region & language"
        description="How dates, times and amounts are shown to you."
      >
        <SettingRow id="set-language" label="Language">
          <SelectControl
            id="set-language"
            value="en"
            options={[{ value: "en", label: "English" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <SettingRow
          id="set-timezone"
          label="Timezone"
          description="Follow-up times and reminders use Pakistan time."
        >
          <SelectControl
            id="set-timezone"
            value="Asia/Karachi"
            options={[{ value: "Asia/Karachi", label: "Pakistan (PKT, UTC+5)" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <SettingRow
          id="set-currency"
          label="Currency"
          description="Commission and payouts are always paid in PKR."
        >
          <SelectControl
            id="set-currency"
            value="PKR"
            options={[{ value: "PKR", label: "Pakistani Rupee (PKR)" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
      </SettingsCard>
      <NotAvailable>
        The Sales Agent portal is shown in English, in Pakistan time and in PKR. Other languages,
        time zones and currencies can't be chosen yet.
      </NotAvailable>
    </div>
  );
}
function NotificationsSection({ settings, onDirtyChange }: Props) {
  const s = useSection("notifications", settings.notifications, null, onDirtyChange);
  const rows: {
    key: Exclude<keyof SalesAgentSettings["notifications"], "email">;
    label: string;
    description: string;
  }[] = [
    { key: "newLead", label: "New Lead", description: "When a lead is assigned to you." },
    {
      key: "followUp",
      label: "Follow-up Reminder",
      description: "Before each booked call, and when one is overdue.",
    },
    {
      key: "order",
      label: "Order",
      description: "When a customer converts or an order is completed.",
    },
    {
      key: "commission",
      label: "Commission",
      description: "When commission is credited or reversed, and rewards.",
    },
    {
      key: "payout",
      label: "Payout",
      description: "When a payout is received, approved, paid or rejected.",
    },
    {
      key: "target",
      label: "Target",
      description: "When you reach 25%, 50%, 75% and 100% of your monthly target.",
    },
  ];
  const off = rows.filter((r) => !s.draft[r.key]).length;
  return (
    <div className="space-y-4">
      <SettingsCard
        id="notifications"
        icon={<Bell className="size-4" />}
        title="Notify me about"
        description={
          off ? `${off} type${off === 1 ? "" : "s"} switched off` : "All notification types are on."
        }
        action={
          <Link
            to="/sales-agent/notifications"
            className="text-xs font-medium text-primary hover:underline"
          >
            Open notifications
          </Link>
        }
      >
        {rows.map((r) => (
          <ToggleRow
            key={r.key}
            id={`set-${r.key}`}
            label={r.label}
            description={r.description}
            checked={s.draft[r.key]}
            onChange={(v) => s.set(r.key, v)}
          />
        ))}
        <ToggleRow
          id="set-email"
          label="Transactional emails"
          description={
            settings.emailDelivery
              ? "Send eligible transactional emails independently of the in-app switches above."
              : "Saved for when TST turns on email delivery. In-app switches are independent."
          }
          checked={s.draft.email}
          onChange={(v) => s.set("email", v)}
        />
      </SettingsCard>
      <p className="px-1 text-xs text-muted-foreground">
        System announcements are always shown. Security and account emails follow TST's delivery
        policy and ignore the optional email switch.
      </p>
      <Bar {...s.bar} />
    </div>
  );
}

function SalesSection({ settings, onDirtyChange }: Props) {
  const s = useSection("sales", settings.sales, settings.savedAt.sales, onDirtyChange);
  return (
    <div className="space-y-4">
      <SettingsCard
        id="sales"
        icon={<Briefcase className="size-4" />}
        title="Defaults"
        description="Used across Leads, Customers and Orders."
      >
        <SettingRow
          id="set-followUpReminder"
          label="Default Follow-up Reminder"
          description="Reminders go out for follow-ups due within the next hour."
        >
          <SelectControl
            id="set-followUpReminder"
            value="60"
            options={[{ value: "60", label: "Within 1 hour" }]}
            onChange={() => {}}
            disabled
          />
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Not available yet — the reminder time is the same for every agent.
          </p>
        </SettingRow>
        <SettingRow
          id="set-leadPriority"
          label="Default Lead Priority"
          description="Pre-selected when you add a lead."
        >
          <SelectControl
            id="set-leadPriority"
            value={s.draft.leadPriority}
            options={[
              { value: "high", label: "High" },
              { value: "medium", label: "Medium" },
              { value: "low", label: "Low" },
            ]}
            onChange={(v) => s.set("leadPriority", v)}
          />
        </SettingRow>
        <SettingRow
          id="set-courseView"
          label="Preferred Course View"
          description="How courses are ordered wherever you choose one."
        >
          <SelectControl
            id="set-courseView"
            value={s.draft.courseView}
            options={[
              { value: "price", label: "By price (lowest first)" },
              { value: "name", label: "Alphabetical (A–Z)" },
              ...(s.draft.courseView === "popular"
                ? [{ value: "popular" as const, label: "Legacy setting (alphabetical)" }]
                : []),
            ]}
            onChange={(v) => s.set("courseView", v)}
          />
        </SettingRow>
      </SettingsCard>
      <Bar {...s.bar} />
    </div>
  );
}

function DisplaySection({ settings, onDirtyChange }: Props) {
  const s = useSection("display", settings.display, settings.savedAt.display, onDirtyChange);
  return (
    <div className="space-y-4">
      <SettingsCard
        id="display"
        icon={<Monitor className="size-4" />}
        title="Appearance"
        description="Changes apply as soon as you save."
      >
        <SettingRow id="set-theme" label="Theme">
          <SelectControl
            id="set-theme"
            value={s.draft.theme}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "system", label: "Match my device" },
            ]}
            onChange={(v) => s.set("theme", v)}
          />
        </SettingRow>
        <ToggleRow
          id="set-compact"
          label="Compact Mode"
          description="Show the sidebar as icons only, for more room."
          checked={s.draft.compact}
          onChange={(v) => s.set("compact", v)}
        />
        <SettingRow
          id="set-density"
          label="Table Density"
          description="Row spacing in every table."
        >
          <SelectControl
            id="set-density"
            value={s.draft.density}
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
            onChange={(v) => s.set("density", v)}
          />
        </SettingRow>
      </SettingsCard>
      <Bar {...s.bar} />
    </div>
  );
}

function SecuritySection() {
  const q = useSalesProfile();
  if (!q.data) return <Skeleton className="h-80 rounded-xl" />;
  return (
    <ProfileSecurity
      passwordChangedAt={q.data.security.passwordChangedAt}
      sessions={q.data.security.sessions}
    />
  );
}

export function SettingsPage({
  section,
  onSectionChange,
}: {
  section: SettingsTab;
  onSectionChange: (s: SettingsTab) => void;
}) {
  const q = useSalesSettings();
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<SettingsTab | null>(null);
  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);
  const meta = SETTINGS_SECTIONS.find((x) => x.key === section) ?? SETTINGS_SECTIONS[0]!;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function select(next: SettingsTab) {
    if (next === section) return;
    if (dirty) setPending(next);
    else go(next);
  }
  function go(next: SettingsTab) {
    setDirty(false);
    onSectionChange(next);
  }

  const props = q.data ? { settings: q.data, onDirtyChange } : null;

  return (
    <PageContainer>
      <PageHeader title="Settings" description="Your preferences for the Sales Agent portal." />

      <div className="mb-4 lg:hidden">
        <label htmlFor="settings-section-mobile" className="sr-only">
          Settings section
        </label>
        <SelectControl
          id="settings-section-mobile"
          value={meta.key}
          options={SETTINGS_SECTIONS.map((x) => ({ value: x.key, label: x.label }))}
          onChange={select}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav
            aria-label="Settings sections"
            className="sticky top-20 rounded-xl border border-border bg-card p-2"
          >
            {SETTINGS_SECTIONS.map((x) => {
              const active = x.key === meta.key;
              return (
                <button
                  key={x.key}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => select(x.key)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary-soft font-medium text-primary"
                      : "text-muted-foreground hover:bg-surface hover:text-foreground",
                  )}
                >
                  <x.icon className="size-4 shrink-0" />
                  <span className="flex-1 truncate">{x.label}</span>
                  {active && dirty ? (
                    <span className="size-2 rounded-full bg-warning" aria-label="Unsaved changes" />
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0">
          <div className="mb-4 flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
              <meta.icon className="size-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{meta.label}</h2>
              <p className="text-sm text-muted-foreground">{meta.description}</p>
            </div>
          </div>

          {q.error ? (
            <div className="rounded-xl border border-border bg-card py-10">
              <ErrorState title="We couldn't load your settings" onRetry={q.refetch} />
            </div>
          ) : meta.key === "security" ? (
            <SecuritySection />
          ) : meta.key === "general" ? (
            <GeneralSection />
          ) : !props ? (
            <Skeleton className="h-80 rounded-xl" />
          ) : meta.key === "notifications" ? (
            <NotificationsSection key="notifications" {...props} />
          ) : meta.key === "sales" ? (
            <SalesSection key="sales" {...props} />
          ) : (
            <DisplaySection key="display" {...props} />
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title="Leave without saving?"
        description="You have unsaved changes in this section. They'll be lost if you switch now."
        confirmLabel="Discard changes"
        destructive
        onConfirm={async () => {
          if (pending) go(pending);
          setPending(null);
        }}
      />
    </PageContainer>
  );
}
