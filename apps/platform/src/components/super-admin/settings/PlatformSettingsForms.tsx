import { useCallback, type ReactNode } from "react";
import { Building2, Clock, KeyRound, Loader2, ShieldAlert, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NumberInput,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "@/components/admin/settings/SettingsBits";
import { useSettingsForm } from "@/components/admin/settings/useSettingsForm";
import type {
  EditablePlatformSettings,
  PlatformSettingsSection,
  PlatformSettingsSections,
} from "@/api/settings";
import { useSavePlatformSettings } from "@/hooks/useAccountSettings";
import { cn } from "@/lib/utils";

/**
 * The platform settings a Super Admin edits (PUT /api/settings/platform). Every section is saved
 * whole and validated again by the server, which applies the values to the systems that enforce
 * them: password validation, new sessions and the idle timeout, the sign-in lockout, public
 * sign-up and partner applications, the sign-in pages' names and Help's contact details.
 */

const noopDirty = () => {};

const savedOn = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

type FormOf<K extends PlatformSettingsSection> = ReturnType<
  typeof useSettingsForm<PlatformSettingsSections[K]>
>;

function useSection<K extends PlatformSettingsSection>(
  ed: EditablePlatformSettings,
  section: K,
  successMessage: string,
) {
  const save = useSavePlatformSettings();
  const onDirtyChange = useCallback(noopDirty, []);
  return useSettingsForm<PlatformSettingsSections[K]>({
    saved: ed.values[section],
    idPrefix: `ps-${section}`,
    onSave: (value) => save(section, value),
    successMessage,
    onDirtyChange,
  });
}

/** Save / Cancel / Restore defaults for one section, with when it was last saved. */
function SectionFooter<K extends PlatformSettingsSection>({
  form,
  ed,
  section,
}: {
  form: FormOf<K>;
  ed: EditablePlatformSettings;
  section: K;
}) {
  const savedAt = ed.savedAt[section];
  return (
    <div className="flex flex-col gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {form.dirty ? (
          <span className="font-medium text-foreground">You have unsaved changes.</span>
        ) : savedAt ? (
          `Last saved ${savedOn(savedAt)}${ed.updatedBy ? ` · by ${ed.updatedBy}` : ""}`
        ) : (
          "Using the server's default values."
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          disabled={form.busy || form.isDefault(ed.defaults[section])}
          onClick={() => form.restore(ed.defaults[section])}
        >
          Restore defaults
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!form.dirty || form.busy}
          onClick={form.cancel}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!form.dirty || form.busy}
          onClick={() => void form.save()}
        >
          {form.busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Save changes
        </Button>
      </div>
    </div>
  );
}

function Card({
  id,
  icon,
  title,
  description,
  footer,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsCard id={id} icon={icon} title={title} description={description}>
      {children}
      {footer}
    </SettingsCard>
  );
}

const range = (ed: EditablePlatformSettings, section: PlatformSettingsSection, field: string) => {
  const l = ed.limits[section]?.[field];
  return l ? `Between ${l.min} and ${l.max}.` : undefined;
};

function PasswordPolicyForm({ ed }: { ed: EditablePlatformSettings }) {
  const f = useSection(ed, "password", "Password policy saved — new passwords must follow it.");
  const d = f.draft;
  return (
    <Card
      id="ps-password-card"
      icon={<KeyRound className="size-4" />}
      title="Password Policy"
      description="Applies to every new or changed password: sign-up, password changes, resets and new team members. Existing passwords keep working."
      footer={<SectionFooter form={f} ed={ed} section="password" />}
    >
      <SettingRow
        id="ps-password-minLength"
        label="Minimum password length"
        description={`At least 8 characters for safety. ${range(ed, "password", "minLength") ?? ""}`}
        error={f.errors["minLength"]}
      >
        <NumberInput
          id="ps-password-minLength"
          value={d.minLength}
          onChange={(v) => f.set("minLength", v)}
          suffix="characters"
          error={f.errors["minLength"]}
        />
      </SettingRow>
      <ToggleRow
        id="ps-password-requireUpper"
        label="Require an upper-case letter"
        checked={d.requireUpper}
        onChange={(v) => f.set("requireUpper", v)}
      />
      <ToggleRow
        id="ps-password-requireLower"
        label="Require a lower-case letter"
        checked={d.requireLower}
        onChange={(v) => f.set("requireLower", v)}
      />
      <ToggleRow
        id="ps-password-requireNumber"
        label="Require a number"
        checked={d.requireNumber}
        onChange={(v) => f.set("requireNumber", v)}
      />
      <ToggleRow
        id="ps-password-requireSymbol"
        label="Require a symbol"
        checked={d.requireSymbol}
        onChange={(v) => f.set("requireSymbol", v)}
      />
    </Card>
  );
}

function SessionPolicyForm({ ed }: { ed: EditablePlatformSettings }) {
  const f = useSection(ed, "sessions", "Session policy saved — it applies to new sign-ins.");
  const d = f.draft;
  return (
    <Card
      id="ps-sessions-card"
      icon={<Clock className="size-4" />}
      title="Session Policy"
      description="How long a sign-in lasts. New lengths apply from the next sign-in; the idle timeout applies to everyone signed in without “Keep me signed in” straight away."
      footer={<SectionFooter form={f} ed={ed} section="sessions" />}
    >
      <SettingRow
        id="ps-sessions-sessionHours"
        label="Normal session"
        description={range(ed, "sessions", "sessionHours")}
        error={f.errors["sessionHours"]}
      >
        <NumberInput
          id="ps-sessions-sessionHours"
          value={d.sessionHours}
          onChange={(v) => f.set("sessionHours", v)}
          suffix="hours"
          error={f.errors["sessionHours"]}
        />
      </SettingRow>
      <SettingRow
        id="ps-sessions-rememberDays"
        label="Remembered session (“Keep me signed in”)"
        description={range(ed, "sessions", "rememberDays")}
        error={f.errors["rememberDays"]}
      >
        <NumberInput
          id="ps-sessions-rememberDays"
          value={d.rememberDays}
          onChange={(v) => f.set("rememberDays", v)}
          suffix="days"
          error={f.errors["rememberDays"]}
        />
      </SettingRow>
      <SettingRow
        id="ps-sessions-idleMinutes"
        label="Idle timeout"
        description={`Signs out a normal session after this long without activity. ${range(ed, "sessions", "idleMinutes") ?? ""}`}
        error={f.errors["idleMinutes"]}
      >
        <NumberInput
          id="ps-sessions-idleMinutes"
          value={d.idleMinutes}
          onChange={(v) => f.set("idleMinutes", v)}
          suffix="minutes"
          error={f.errors["idleMinutes"]}
        />
      </SettingRow>
    </Card>
  );
}

function SignInPolicyForm({ ed }: { ed: EditablePlatformSettings }) {
  const f = useSection(ed, "signIn", "Failed sign-in policy saved.");
  const d = f.draft;
  return (
    <Card
      id="ps-signIn-card"
      icon={<ShieldAlert className="size-4" />}
      title="Failed Sign-in Policy"
      description="After this many wrong passwords for one account, sign-in (and password re-checks) for it pause until the lockout ends. Applies immediately."
      footer={<SectionFooter form={f} ed={ed} section="signIn" />}
    >
      <SettingRow
        id="ps-signIn-maxFailedAttempts"
        label="Maximum failed attempts"
        description={range(ed, "signIn", "maxFailedAttempts")}
        error={f.errors["maxFailedAttempts"]}
      >
        <NumberInput
          id="ps-signIn-maxFailedAttempts"
          value={d.maxFailedAttempts}
          onChange={(v) => f.set("maxFailedAttempts", v)}
          suffix="attempts"
          error={f.errors["maxFailedAttempts"]}
        />
      </SettingRow>
      <SettingRow
        id="ps-signIn-lockoutMinutes"
        label="Lockout duration"
        description={`Failures are counted over this period too. ${range(ed, "signIn", "lockoutMinutes") ?? ""}`}
        error={f.errors["lockoutMinutes"]}
      >
        <NumberInput
          id="ps-signIn-lockoutMinutes"
          value={d.lockoutMinutes}
          onChange={(v) => f.set("lockoutMinutes", v)}
          suffix="minutes"
          error={f.errors["lockoutMinutes"]}
        />
      </SettingRow>
    </Card>
  );
}

function RegistrationForm({ ed }: { ed: EditablePlatformSettings }) {
  const f = useSection(ed, "registration", "Registration settings saved.");
  const d = f.draft;
  return (
    <Card
      id="ps-registration-card"
      icon={<UserPlus className="size-4" />}
      title="Registration"
      description="Public sign-up. Existing accounts keep working either way, and staff can still add learners and affiliates."
      footer={<SectionFooter form={f} ed={ed} section="registration" />}
    >
      <ToggleRow
        id="ps-registration-learnerRegistration"
        label="Learner self-registration"
        description="Learners can create an account from the public sign-up page. When off, the page explains that sign-up is unavailable."
        checked={d.learnerRegistration}
        onChange={(v) => f.set("learnerRegistration", v)}
      />
      <ToggleRow
        id="ps-registration-affiliateApplications"
        label="Public partner applications"
        description="Partners apply publicly and staff approve them in Affiliates. When off, the application page explains that applications are closed."
        checked={d.affiliateApplications}
        onChange={(v) => f.set("affiliateApplications", v)}
      />
    </Card>
  );
}

function TextField({
  id,
  value,
  onChange,
  error,
  type = "text",
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
  type?: string;
  placeholder?: string;
}) {
  return (
    <Input
      id={id}
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={Boolean(error)}
      aria-describedby={error ? `${id}-error` : undefined}
      className={cn("h-10", error && "border-destructive")}
    />
  );
}

function IdentityForm({ ed }: { ed: EditablePlatformSettings }) {
  const f = useSection(ed, "identity", "Organization details saved.");
  const d = f.draft;
  const field = (
    key: keyof typeof d,
    label: string,
    description: string,
    opts: { type?: string; placeholder?: string } = {},
  ) => (
    <SettingRow
      id={`ps-identity-${key}`}
      label={label}
      description={description}
      error={f.errors[key]}
    >
      <TextField
        id={`ps-identity-${key}`}
        value={d[key]}
        onChange={(v) => f.set(key, v)}
        error={f.errors[key]}
        {...opts}
      />
    </SettingRow>
  );
  return (
    <Card
      id="ps-identity-card"
      icon={<Building2 className="size-4" />}
      title="Organization & Platform Identity"
      description="The names on the sign-in pages and the support contacts every portal's Help shows. Leave a contact empty to hide it."
      footer={<SectionFooter form={f} ed={ed} section="identity" />}
    >
      {field("platformName", "Platform display name", "Shown on the sign-in pages and here.")}
      {field("organizationName", "Organization name", "Shown in the sign-in pages' footer.")}
      {field("supportEmail", "Support email", "Shown in Help.", {
        type: "email",
        placeholder: "support@example.com",
      })}
      {field("supportPhone", "Support phone", "Shown in Help.", {
        placeholder: "+92 300 1234567",
      })}
      {field("supportWhatsapp", "Support WhatsApp", "Shown in Help.", {
        placeholder: "+92 300 1234567",
      })}
      {field("supportHours", "Support hours", "Shown in Help.", {
        placeholder: "Mon–Fri, 9 am – 6 pm",
      })}
    </Card>
  );
}

/** Password, session, sign-in and registration settings. */
export function PlatformAccessSettings({ ed }: { ed: EditablePlatformSettings }) {
  return (
    <>
      <PasswordPolicyForm ed={ed} />
      <SessionPolicyForm ed={ed} />
      <SignInPolicyForm ed={ed} />
      <RegistrationForm ed={ed} />
    </>
  );
}

export function PlatformIdentitySettings({ ed }: { ed: EditablePlatformSettings }) {
  return <IdentityForm ed={ed} />;
}

export function PlatformMaintenanceSettings({ ed }: { ed: EditablePlatformSettings }) {
  const f = useSection(ed, "maintenance", "Maintenance setting saved.");
  return (
    <Card
      id="ps-maintenance-card"
      icon={<ShieldAlert className="size-4" />}
      title="System Maintenance"
      description="Blocks ordinary business APIs. Your private Super Admin session retains access to turn it off. Sign-in, password recovery and committed background jobs remain available."
      footer={<SectionFooter form={f} ed={ed} section="maintenance" />}
    >
      <ToggleRow
        id="ps-maintenance-enabled"
        label="System maintenance mode"
        checked={f.draft.enabled}
        onChange={(enabled) => f.set("enabled", enabled)}
      />
    </Card>
  );
}
