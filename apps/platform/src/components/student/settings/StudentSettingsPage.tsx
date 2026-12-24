import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, Eye, Globe, GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSettingsActions, useStudentSettings } from "@/hooks/useStudentPortal";
import { cn } from "@/lib/utils";
import { AccountSecurity } from "../../account/AccountSecurity";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import {
  NotAvailable,
  SaveBar,
  SelectControl,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "../../admin/settings/SettingsBits";
import {
  STUDENT_LEARNING_DEFAULTS,
  STUDENT_NOTIFICATION_DEFAULTS,
  STUDENT_SETTINGS_SECTIONS,
  type StudentSettings,
  type StudentSettingsSection,
  type StudentSettingsTab,
} from "./settingsMeta";

const DEFAULTS = {
  notifications: STUDENT_NOTIFICATION_DEFAULTS,
  learning: STUDENT_LEARNING_DEFAULTS,
};

/** Draft for one section: unsaved changes, save (to the server), cancel and restore defaults. */
function useSection<K extends StudentSettingsSection>(
  section: K,
  saved: StudentSettings[K],
  savedAt: string | null,
  onDirtyChange: (dirty: boolean) => void,
) {
  const { updateSettings } = useSettingsActions();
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
  const defaults = DEFAULTS[section] as StudentSettings[K];

  return {
    draft,
    set: <F extends keyof StudentSettings[K]>(field: F, value: StudentSettings[K][F]) =>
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
        } catch (e) {
          toast.error(errorMessage(e, "Couldn't save your settings. Try again."));
        } finally {
          setBusy(false);
        }
      },
    },
  };
}

type Props = { settings: StudentSettings; onDirtyChange: (dirty: boolean) => void };

function Bar(props: ReturnType<typeof useSection>["bar"]) {
  return <SaveBar {...props} onSave={() => void props.onSave()} />;
}

/** The portal runs in English, Pakistan time and PKR for every learner. */
function GeneralSection() {
  return (
    <div className="space-y-4">
      <SettingsCard
        id="general"
        icon={<Globe className="size-4" />}
        title="Region & language"
        description="How dates, times and prices are shown to you."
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
          description="Batch start times and reminders use Pakistan time."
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
          description="Course prices are charged and shown in PKR."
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
        The learner portal is shown in English, in Pakistan time and in PKR. Other languages, time
        zones and currencies can't be chosen yet.
      </NotAvailable>
    </div>
  );
}

function NotificationsSection({ settings, onDirtyChange }: Props) {
  const s = useSection("notifications", settings.notifications, null, onDirtyChange);
  const rows: {
    key: Exclude<keyof StudentSettings["notifications"], "email">;
    label: string;
    description: string;
  }[] = [
    {
      key: "course",
      label: "Course notifications",
      description: "Enrollments, course access and completion.",
    },
    {
      key: "certificate",
      label: "Certificate notifications",
      description: "When a certificate is issued.",
    },
    {
      key: "order",
      label: "Order notifications",
      description: "Payments received, pending or failed, and refunds.",
    },
    {
      key: "reward",
      label: "Reward notifications",
      description: "Loyalty points and rewards you can redeem.",
    },
    {
      key: "announcement",
      label: "Announcements",
      description: "New courses, maintenance and platform news.",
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
            to="/student/notifications"
            className="text-xs font-medium text-primary hover:underline"
          >
            Open notifications
          </Link>
        }
      >
        <ToggleRow
          id="set-email"
          label="Email notifications"
          description={
            settings.emailDelivery
              ? "Send eligible transactional emails independently of the in-app switches below."
              : "Saved for when TST turns on email delivery. In-app switches are independent."
          }
          checked={s.draft.email}
          onChange={(v) => s.set("email", v)}
        />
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
      </SettingsCard>
      <p className="px-1 text-xs text-muted-foreground">
        Switched-off types stop reaching your in-app notification center. Security and account
        emails follow TST's delivery policy and ignore the optional email switch.
      </p>
      <Bar {...s.bar} />
    </div>
  );
}

function LearningSection({ settings, onDirtyChange }: Props) {
  const s = useSection("learning", settings.learning, settings.savedAt.learning, onDirtyChange);
  return (
    <div className="space-y-4">
      <SettingsCard
        id="learning"
        icon={<GraduationCap className="size-4" />}
        title="Courses"
        description="Applies to My Courses."
      >
        <SettingRow
          id="set-courseView"
          label="Preferred course view"
          description="How My Courses lists your courses."
        >
          <SelectControl
            id="set-courseView"
            value={s.draft.courseView}
            options={[
              { value: "grid", label: "Cards (grid)" },
              { value: "list", label: "Compact list" },
            ]}
            onChange={(v) => s.set("courseView", v)}
          />
        </SettingRow>
      </SettingsCard>
      <Bar {...s.bar} />
    </div>
  );
}

function PrivacySection() {
  const options = [{ value: "staff" as const, label: "Only me and TST staff" }];
  return (
    <div className="space-y-4">
      <SettingsCard
        id="privacy"
        icon={<Eye className="size-4" />}
        title="Visibility"
        description="TST staff can always see what they need to support you."
      >
        <SettingRow
          id="set-profile"
          label="Profile visibility"
          description="Your name, photo and city."
        >
          <SelectControl
            id="set-profile"
            value="staff"
            options={options}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <SettingRow
          id="set-activity"
          label="Learning activity visibility"
          description="Your courses, enrollments and certificates."
        >
          <SelectControl
            id="set-activity"
            value="staff"
            options={options}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
      </SettingsCard>
      <NotAvailable>
        Other learners and instructors can't see your profile or learning in the portal, so there's
        nothing to share yet. Only you and TST staff see them.
      </NotAvailable>
    </div>
  );
}

export function StudentSettingsPage({
  section,
  onSectionChange,
}: {
  section: StudentSettingsTab;
  onSectionChange: (s: StudentSettingsTab) => void;
}) {
  const q = useStudentSettings();
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<StudentSettingsTab | null>(null);
  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);
  const meta =
    STUDENT_SETTINGS_SECTIONS.find((x) => x.key === section) ?? STUDENT_SETTINGS_SECTIONS[0];

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function select(next: StudentSettingsTab) {
    if (next === section) return;
    if (dirty) setPending(next);
    else go(next);
  }
  function go(next: StudentSettingsTab) {
    setDirty(false);
    onSectionChange(next);
  }

  const props = q.data ? { settings: q.data, onDirtyChange } : null;

  return (
    <PageContainer>
      <PageHeader title="Settings" description="Your preferences for the learner portal." />

      <div className="mb-4 lg:hidden">
        <label htmlFor="settings-section-mobile" className="sr-only">
          Settings section
        </label>
        <SelectControl
          id="settings-section-mobile"
          value={meta.key}
          options={STUDENT_SETTINGS_SECTIONS.map((x) => ({ value: x.key, label: x.label }))}
          onChange={select}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav
            aria-label="Settings sections"
            className="sticky top-20 rounded-xl border border-border bg-card p-2"
          >
            {STUDENT_SETTINGS_SECTIONS.map((x) => {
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

        <div className="min-w-0 max-w-3xl">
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
            <AccountSecurity accountLabel="learner account" />
          ) : meta.key === "general" ? (
            <GeneralSection />
          ) : meta.key === "privacy" ? (
            <PrivacySection />
          ) : !props ? (
            <Skeleton className="h-80 rounded-xl" />
          ) : meta.key === "notifications" ? (
            <NotificationsSection key="notifications" {...props} />
          ) : (
            <LearningSection key="learning" {...props} />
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
