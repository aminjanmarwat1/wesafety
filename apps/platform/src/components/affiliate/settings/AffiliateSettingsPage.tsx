import { useCallback, useEffect, useState, type JSX } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useAffiliateSettings } from "@/hooks/useAffiliatePortal";
import { cn } from "@/lib/utils";
import { AccountSecurity } from "../../account/AccountSecurity";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import { SelectControl } from "../../admin/settings/SettingsBits";
import {
  GeneralSection,
  NotificationsSection,
  PayoutSection,
  ReferralSection,
  type SectionProps,
} from "./SettingsSections";
import { AFFILIATE_SETTINGS_SECTIONS, type SettingsSectionKey } from "./settingsMeta";

const SECTIONS: Record<SettingsSectionKey, (props: SectionProps) => JSX.Element> = {
  general: () => <GeneralSection />,
  notifications: NotificationsSection,
  referral: () => <ReferralSection />,
  payout: () => <PayoutSection />,
  security: () => <AccountSecurity accountLabel="affiliate account" />,
};

export function AffiliateSettingsPage({
  section,
  onSectionChange,
}: {
  section: SettingsSectionKey;
  onSectionChange: (section: SettingsSectionKey) => void;
}) {
  const q = useAffiliateSettings();
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<SettingsSectionKey | null>(null);
  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);
  const meta =
    AFFILIATE_SETTINGS_SECTIONS.find((s) => s.key === section) ?? AFFILIATE_SETTINGS_SECTIONS[0]!;
  const Section = SECTIONS[meta.key];

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function select(next: SettingsSectionKey) {
    if (next === section) return;
    if (dirty) setPending(next);
    else go(next);
  }

  function go(next: SettingsSectionKey) {
    setDirty(false);
    onSectionChange(next);
  }

  return (
    <PageContainer>
      <PageHeader title="Settings" description="Manage your account preferences." />

      <div className="mb-4 lg:hidden">
        <label htmlFor="settings-section-mobile" className="sr-only">
          Settings section
        </label>
        <SelectControl
          id="settings-section-mobile"
          value={meta.key}
          options={AFFILIATE_SETTINGS_SECTIONS.map((s) => ({ value: s.key, label: s.label }))}
          onChange={select}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav
            aria-label="Settings sections"
            className="sticky top-20 rounded-xl border border-border bg-card p-2 shadow-card"
          >
            {AFFILIATE_SETTINGS_SECTIONS.map((s) => {
              const active = s.key === meta.key;
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => select(s.key)}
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
          </nav>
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
          ) : !q.data ? (
            <div className="space-y-4" aria-busy="true" aria-label="Loading your settings">
              <Skeleton className="h-64 rounded-xl" />
              <Skeleton className="h-40 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ) : (
            <Section key={meta.key} view={q.data} onDirtyChange={onDirtyChange} />
          )}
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
