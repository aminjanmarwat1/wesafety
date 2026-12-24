import { useCallback, useEffect, useState, type JSX } from "react";
import { Lock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { cn } from "@/lib/utils";
import type { SettingsSection } from "@/services/adminSettingsApi";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { NotificationsSection } from "./NotificationSettings";
import {
  DisplaySection,
  GeneralSection,
  ProfileSection,
  type SectionProps,
} from "./PersonalSettings";
import { CommissionsSection, LoyaltySection, ReferralsSection } from "./ProgrammeSettings";
import { SelectControl } from "./SettingsBits";
import { SECTION_META } from "./settingsMeta";

const SECTIONS: Record<SettingsSection, (props: SectionProps) => JSX.Element> = {
  general: GeneralSection,
  profile: ProfileSection,
  notifications: NotificationsSection,
  display: DisplaySection,
  commissions: CommissionsSection,
  referrals: ReferralsSection,
  loyalty: LoyaltySection,
};

const SUPER_ADMIN_ONLY = [
  "Database and backups",
  "API keys and integrations",
  "System configuration",
  "Users, roles and permissions",
  "Security infrastructure",
];

const GROUPS = ["Personal", "Programme preferences"] as const;

function SettingsNav({
  section,
  dirty,
  onSelect,
}: {
  section: SettingsSection;
  dirty: boolean;
  onSelect: (s: SettingsSection) => void;
}) {
  return (
    <nav
      aria-label="Settings sections"
      className="rounded-xl border border-border bg-card p-2 shadow-card"
    >
      {GROUPS.map((group) => (
        <div key={group} className="py-1">
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {group}
          </p>
          {SECTION_META.filter((s) => s.group === group).map((s) => {
            const active = s.key === section;
            return (
              <button
                key={s.key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onSelect(s.key)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-primary-soft font-medium text-primary"
                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                )}
              >
                <s.icon className="size-4 shrink-0" />
                <span className="flex-1 truncate">{s.label}</span>
                {active && dirty ? (
                  <span className="size-2 rounded-full bg-warning" aria-label="Unsaved changes" />
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function SuperAdminOnly() {
  return (
    <div className="rounded-xl border border-dashed border-border-strong bg-surface/60 p-4">
      <p className="flex items-center gap-2 text-xs font-semibold">
        <Lock className="size-3.5 text-muted-foreground" />
        Handled by a Super Admin
      </p>
      <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
        {SUPER_ADMIN_ONLY.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <span className="size-1 rounded-full bg-muted-foreground/60" aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted-foreground">
        These aren't available to Admins. Contact a Super Admin if something needs changing.
      </p>
    </div>
  );
}

export function SettingsPage({
  section,
  onSectionChange,
}: {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
}) {
  const q = useAdminSettings();
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<SettingsSection | null>(null);
  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);
  const guard = q.data?.settings.general.confirmUnsaved ?? true;
  const meta = SECTION_META.find((s) => s.key === section) ?? SECTION_META[0]!;
  const Section = SECTIONS[meta.key];

  useEffect(() => {
    if (!dirty || !guard) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, guard]);

  function select(next: SettingsSection) {
    if (next === section) return;
    if (dirty && guard) setPending(next);
    else go(next);
  }

  function go(next: SettingsSection) {
    setDirty(false);
    onSectionChange(next);
  }

  return (
    <PageContainer>
      <PageHeader
        title="Settings"
        description="Your preferences for the Admin panel. Platform-wide settings stay with a Super Admin."
      />

      <div className="mb-4 lg:hidden">
        <label htmlFor="settings-section-mobile" className="sr-only">
          Settings section
        </label>
        <SelectControl
          id="settings-section-mobile"
          value={meta.key}
          options={SECTION_META.map((s) => ({ value: s.key, label: s.label }))}
          onChange={select}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-4">
            <SettingsNav section={meta.key} dirty={dirty} onSelect={select} />
            <SuperAdminOnly />
          </div>
        </aside>

        <div className="min-w-0">
          <div className="mb-4 flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <meta.icon className="size-5" />
            </span>
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{meta.label}</h2>
              <p className="text-sm text-muted-foreground">{meta.description}</p>
            </div>
          </div>

          {q.error ? (
            <div className="rounded-xl border border-border bg-card py-10 shadow-card">
              <ErrorState
                title="We couldn't load your settings"
                description="Check your connection and try again."
                onRetry={q.refetch}
              />
            </div>
          ) : q.loading || !q.data ? (
            <div className="space-y-4" aria-busy="true" aria-label="Loading your settings">
              <Skeleton className="h-72 rounded-xl" />
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ) : (
            <Section key={meta.key} view={q.data} onDirtyChange={onDirtyChange} />
          )}

          <div className="mt-5 lg:hidden">
            <SuperAdminOnly />
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title="Discard unsaved changes?"
        description={`Your changes in “${meta.label}” haven't been saved yet.`}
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
