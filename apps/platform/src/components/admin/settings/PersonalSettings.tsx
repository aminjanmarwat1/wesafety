import { Link } from "@tanstack/react-router";
import {
  Accessibility,
  ArrowUpRight,
  Eye,
  Moon,
  Palette,
  Settings2,
  SlidersHorizontal,
  Sun,
  SunMoon,
  UserRound,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useAdminProfile } from "@/hooks/useAdminProfile";
import { useSettingsMutations } from "@/hooks/useAdminSettings";
import { usePlatformSettings } from "@/hooks/useAccountSettings";
import { cn } from "@/lib/utils";
import {
  SETTINGS_DEFAULTS,
  type AdminSettingsView,
  type DisplaySettings,
  type GeneralSettings,
} from "@/services/adminSettingsApi";
import { ChoiceChips } from "../common/FormBits";
import { ProfileAvatar } from "../profile/ProfileAvatar";
import {
  ManagedCard,
  NotAvailable,
  SaveBar,
  SelectControl,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "./SettingsBits";
import { DATE_FORMAT_OPTIONS, LANDING_OPTIONS } from "./settingsMeta";
import { useSettingsForm } from "./useSettingsForm";

export interface SectionProps {
  view: AdminSettingsView;
  onDirtyChange: (dirty: boolean) => void;
}

// ---------------------------------------------------------------------------
// General
// ---------------------------------------------------------------------------

export function GeneralSection({ view, onDirtyChange }: SectionProps) {
  const { save } = useSettingsMutations();
  const platform = usePlatformSettings().data;
  const f = useSettingsForm<GeneralSettings>({
    saved: view.settings.general,
    idPrefix: "set-general",
    onSave: (v) => save("general", v),
    successMessage: "General settings saved.",
    onDirtyChange,
  });
  const d = f.draft;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="general-workspace"
        icon={<Settings2 className="size-4" />}
        title="Working in the Admin panel"
        description="Applies to your account only, on every device."
      >
        <SettingRow
          id="set-general-landingPage"
          label="Start page"
          description="Where you land after signing in."
        >
          <SelectControl
            id="set-general-landingPage"
            value={d.landingPage}
            options={LANDING_OPTIONS}
            onChange={(v) => f.set("landingPage", v)}
          />
        </SettingRow>
        <ToggleRow
          id="set-general-confirmUnsaved"
          label="Warn me about unsaved changes"
          description="Ask before leaving a settings page you've changed."
          checked={d.confirmUnsaved}
          onChange={(v) => f.set("confirmUnsaved", v)}
        />
        <SettingRow
          id="set-general-dateFormat"
          label="Date format"
          description="Tables and exports use one format for everyone."
        >
          <SelectControl
            id="set-general-dateFormat"
            value={DATE_FORMAT_OPTIONS[0]!.value}
            options={DATE_FORMAT_OPTIONS.slice(0, 1)}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <div className="px-5 py-4">
          <p className="text-sm font-medium text-muted-foreground">Week starts on Monday</p>
        </div>
        <SettingRow
          id="set-general-rowsPerPage"
          label="Rows per page"
          description="Each table lets you pick its page size."
        >
          <SelectControl
            id="set-general-rowsPerPage"
            value="table"
            options={[{ value: "table", label: "Set in each table" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <ToggleRow
          id="set-general-rememberFilters"
          label="Remember table filters"
          description="Filters live in each page's address, so a bookmarked link keeps them."
          checked={false}
          disabled
          onChange={() => {}}
        />
      </SettingsCard>

      <NotAvailable>
        A personal date format, week start, page size and remembered filters can't be chosen yet —
        those controls are disabled and nothing is saved for them.
      </NotAvailable>

      <ManagedCard
        title="Workspace"
        items={[
          { label: "Organisation", value: "TST Partner" },
          { label: "Platform currency", value: platform?.general.currency ?? "—" },
          { label: "Platform time zone", value: platform?.general.timezone ?? "—" },
          { label: "Language", value: "English" },
        ]}
        note="These apply to everyone on the platform and come from the server configuration."
      />

      <SaveBar
        dirty={f.dirty}
        busy={f.busy}
        savedAt={view.savedAt.general}
        onSave={() => void f.save()}
        onCancel={f.cancel}
        onRestore={() => f.restore(SETTINGS_DEFAULTS.general)}
        canRestore={!f.isDefault(SETTINGS_DEFAULTS.general)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profile — a summary of the real profile; it's edited on the profile page.
// ---------------------------------------------------------------------------

export function ProfileSection(_props: SectionProps) {
  const q = useAdminProfile();
  if (q.error) return <ErrorState title="We couldn't load your profile" onRetry={q.refetch} />;
  if (q.loading || !q.data)
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading your profile">
        <Skeleton className="h-60 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
      </div>
    );
  const p = q.data;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="profile-details"
        icon={<UserRound className="size-4" />}
        title="Profile details"
        description="How you appear to other staff across the panel."
        action={
          <Link
            to="/admin/profile"
            className="hidden items-center gap-1 rounded-md text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
          >
            Open full profile
            <ArrowUpRight className="size-3.5" />
          </Link>
        }
      >
        <div className="flex items-center gap-3 px-5 py-4">
          <ProfileAvatar name={p.name} photo={p.photo} className="size-12" />
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium">{p.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {[p.role, p.department, p.email].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-4 text-sm sm:grid-cols-2">
          {[
            ["Job title", p.jobTitle],
            ["Phone", p.phone],
            ["City", p.location],
            ["Employee ID", p.employeeId],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-right font-medium">
                {v || <span className="font-normal text-muted-foreground">Not set</span>}
              </dd>
            </div>
          ))}
        </dl>
      </SettingsCard>

      <SettingsCard
        id="profile-visibility"
        icon={<Eye className="size-4" />}
        title="Visibility"
        description="What other staff see on your profile card."
      >
        <ToggleRow
          id="set-profile-showEmail"
          label="Show my email address"
          checked
          disabled
          onChange={() => {}}
        />
        <ToggleRow
          id="set-profile-showPhone"
          label="Show my phone number"
          checked={false}
          disabled
          onChange={() => {}}
        />
        <ToggleRow
          id="set-profile-shareActivity"
          label="Share my recent activity"
          checked={false}
          disabled
          onChange={() => {}}
        />
      </SettingsCard>

      <NotAvailable>
        Staff don't have profile cards yet, so there's nothing to show or hide. Your phone, city and
        photo are edited on{" "}
        <Link to="/admin/profile" className="font-medium text-primary hover:underline">
          your profile page
        </Link>
        ; your name, email, role and department are managed by a Super Admin.
      </NotAvailable>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Display preferences
// ---------------------------------------------------------------------------

const THEMES: {
  value: DisplaySettings["theme"];
  label: string;
  icon: typeof Sun;
  preview: string;
}[] = [
  { value: "light", label: "Light", icon: Sun, preview: "bg-white" },
  { value: "dark", label: "Dark", icon: Moon, preview: "bg-slate-900" },
  {
    value: "system",
    label: "Match my device",
    icon: SunMoon,
    preview: "bg-[linear-gradient(135deg,white_50%,#0f172a_50%)]",
  },
];

function ThemePicker({
  value,
  onChange,
}: {
  value: DisplaySettings["theme"];
  onChange: (v: DisplaySettings["theme"]) => void;
}) {
  return (
    <div
      id="set-display-theme"
      role="radiogroup"
      aria-label="Theme"
      className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3"
    >
      {THEMES.map((t) => {
        const active = value === t.value;
        return (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "rounded-xl border p-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "border-primary ring-1 ring-primary"
                : "border-border hover:border-border-strong",
            )}
          >
            <span
              className={cn(
                "relative block h-20 overflow-hidden rounded-lg border border-border",
                t.preview,
              )}
              aria-hidden="true"
            >
              <span className="absolute inset-y-0 left-0 w-1/4 bg-slate-800" />
              <span
                className={cn(
                  "absolute left-[32%] top-3 h-2 w-1/3 rounded-full",
                  t.value === "dark" ? "bg-slate-600" : "bg-slate-200",
                )}
              />
              <span className="absolute left-[32%] top-7 h-6 w-[58%] rounded-md bg-blue-500/80" />
            </span>
            <span className="mt-2 flex items-center gap-1.5 px-1 text-sm font-medium">
              <t.icon className="size-4 text-muted-foreground" />
              {t.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function DisplaySection({ view, onDirtyChange }: SectionProps) {
  const { save } = useSettingsMutations();
  const f = useSettingsForm<DisplaySettings>({
    saved: view.settings.display,
    idPrefix: "set-display",
    onSave: (v) => save("display", v),
    successMessage: "Display preferences saved.",
    onDirtyChange,
  });
  const d = f.draft;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="display-theme"
        icon={<Palette className="size-4" />}
        title="Theme"
        description="Applies to the Admin panel on this browser once you save."
      >
        <ThemePicker value={d.theme} onChange={(v) => f.set("theme", v)} />
      </SettingsCard>

      <SettingsCard
        id="display-layout"
        icon={<SlidersHorizontal className="size-4" />}
        title="Layout"
        description="Make the panel easier to read."
      >
        <div className="px-5 py-4">
          <ChoiceChips
            id="set-display-textSize"
            label="Text size"
            value={d.textSize}
            options={[
              { value: "small", label: "Smaller", description: "Fits more on screen" },
              { value: "default", label: "Default" },
              { value: "large", label: "Larger", description: "Easier to read" },
            ]}
            onChange={(v) => f.set("textSize", v)}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        id="display-a11y"
        icon={<Accessibility className="size-4" />}
        title="Accessibility"
        description="Comfort settings for motion."
      >
        <ToggleRow
          id="set-display-reduceMotion"
          label="Reduce motion"
          description="Turn off sliding, fading and other animations."
          checked={d.reduceMotion}
          onChange={(v) => f.set("reduceMotion", v)}
        />
      </SettingsCard>

      <SaveBar
        dirty={f.dirty}
        busy={f.busy}
        savedAt={view.savedAt.display}
        onSave={() => void f.save()}
        onCancel={f.cancel}
        onRestore={() => f.restore(SETTINGS_DEFAULTS.display)}
        canRestore={!f.isDefault(SETTINGS_DEFAULTS.display)}
      />
    </div>
  );
}
