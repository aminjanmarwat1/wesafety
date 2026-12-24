import { Link } from "@tanstack/react-router";
import { BellRing, Building2, CalendarClock, Globe2, Link2, Lock, Mail, Radar } from "lucide-react";
import { useAffiliateMutations } from "@/hooks/useAffiliatePortal";
import { useProgrammeRules } from "@/hooks/useAccountSettings";
import { formatCurrency } from "@/lib/format";
import {
  NotAvailable,
  SaveBar,
  SelectControl,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "../../admin/settings/SettingsBits";
import {
  AFFILIATE_NOTIFICATION_DEFAULTS,
  type AffiliateNotificationPrefs,
  type AffiliateSettingsView,
} from "./settingsMeta";
import { useAffiliateSettingsForm } from "./useAffiliateSettingsForm";

export interface SectionProps {
  view: AffiliateSettingsView;
  onDirtyChange: (dirty: boolean) => void;
}

/** Read-only rules TST sets for every partner (from the server configuration). */
function SetByTst({ title, items }: { title: string; items: { label: string; value: string }[] }) {
  return (
    <section
      aria-label={title}
      className="rounded-xl border border-dashed border-border-strong bg-surface/60 p-5"
    >
      <div className="flex items-center gap-2">
        <Lock className="size-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          Set by TST
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {items.map((i) => (
          <div key={i.label} className="flex items-baseline justify-between gap-3 text-sm">
            <dt className="text-muted-foreground">{i.label}</dt>
            <dd className="text-right font-medium">{i.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------------------
// General — the portal runs in English, Pakistan time and PKR for every partner.
// ---------------------------------------------------------------------------

export function GeneralSection() {
  const rules = useProgrammeRules().data;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="aff-general"
        icon={<Globe2 className="size-4" />}
        title="Regional preferences"
        description="How dates, times and amounts are shown to you."
      >
        <SettingRow id="set-general-language" label="Language">
          <SelectControl
            id="set-general-language"
            value="en"
            options={[{ value: "en", label: "English" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <SettingRow id="set-general-timezone" label="Time zone">
          <SelectControl
            id="set-general-timezone"
            value="tz"
            options={[{ value: "tz", label: rules?.timezone ?? "Asia/Karachi" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <SettingRow
          id="set-general-currency"
          label="Currency"
          description="Commissions are always earned and paid in this currency."
        >
          <SelectControl
            id="set-general-currency"
            value="cur"
            options={[{ value: "cur", label: rules?.currency ?? "PKR" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
      </SettingsCard>
      <NotAvailable>
        The partner portal is shown in English, in Pakistan time and in PKR for everyone. Other
        languages, time zones and currencies can't be chosen yet.
      </NotAvailable>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notifications (stored on the server — /api/notifications/preferences)
// ---------------------------------------------------------------------------

export function NotificationsSection({ view, onDirtyChange }: SectionProps) {
  const { saveSettings } = useAffiliateMutations();
  const f = useAffiliateSettingsForm<AffiliateNotificationPrefs>({
    saved: view.notifications,
    idPrefix: "set-notifications",
    onSave: (v) => saveSettings(v),
    successMessage: "Notification settings saved.",
    onDirtyChange,
  });
  const d = f.draft;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="aff-notify-email"
        icon={<Mail className="size-4" />}
        title="Email"
        description="Sent to the email you sign in with."
      >
        <ToggleRow
          id="set-notifications-email"
          label="Email notifications"
          description={
            view.emailDelivery
              ? "Send eligible transactional emails independently of the in-app switches below."
              : "Saved for when TST turns on email delivery. In-app notifications follow the switches below."
          }
          checked={d.email}
          onChange={(v) => f.set("email", v)}
        />
      </SettingsCard>

      <p className="px-1 text-xs text-muted-foreground">
        Security and account emails follow TST's delivery policy and ignore this optional email
        switch.
      </p>

      <SettingsCard
        id="aff-notify-topics"
        icon={<BellRing className="size-4" />}
        title="What to tell me about"
        description="Turning one off stops new ones of that kind reaching your Notifications page and the bell."
      >
        <ToggleRow
          id="set-notifications-referrals"
          label="Referral notifications"
          description="When someone you referred enrolls and pays."
          checked={d.referrals}
          onChange={(v) => f.set("referrals", v)}
        />
        <ToggleRow
          id="set-notifications-commissions"
          label="Commission notifications"
          description="When a commission is approved or your balance is ready for payout."
          checked={d.commissions}
          onChange={(v) => f.set("commissions", v)}
        />
        <ToggleRow
          id="set-notifications-payouts"
          label="Payout notifications"
          description="When a payout is sent or a request is rejected."
          checked={d.payouts}
          onChange={(v) => f.set("payouts", v)}
        />
        <ToggleRow
          id="set-notifications-campaigns"
          label="Campaign notifications"
          description="When TST launches a new campaign you can promote."
          checked={d.campaigns}
          onChange={(v) => f.set("campaigns", v)}
        />
        <ToggleRow
          id="set-notifications-announcements"
          label="Important announcements"
          description="Changes to your agreement, payouts or the portal."
          checked
          disabled
          onChange={() => {}}
          lockedNote="Always on — TST sends these to every partner."
        />
      </SettingsCard>

      <SaveBar
        dirty={f.dirty}
        busy={f.busy}
        savedAt={null}
        onSave={() => void f.save()}
        onCancel={f.cancel}
        onRestore={() => f.restore(AFFILIATE_NOTIFICATION_DEFAULTS)}
        canRestore={!f.isDefault(AFFILIATE_NOTIFICATION_DEFAULTS)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Referral preferences — link defaults and tracking choices aren't supported yet.
// ---------------------------------------------------------------------------

export function ReferralSection() {
  const rules = useProgrammeRules().data;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="aff-referral-links"
        icon={<Link2 className="size-4" />}
        title="New referral links"
        description="Where your new links send people."
      >
        <SettingRow
          id="set-referral-landing"
          label="Default landing page"
          description="You choose the page each time you create a link."
        >
          <SelectControl
            id="set-referral-landing"
            value="each"
            options={[{ value: "each", label: "Chosen for each link" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
      </SettingsCard>

      <SettingsCard
        id="aff-referral-tracking"
        icon={<Radar className="size-4" />}
        title="Tracking preferences"
        description="How visits through your links are counted."
      >
        <ToggleRow
          id="set-referral-excludeOwnClicks"
          label="Exclude my own clicks"
          description="Don't count clicks from devices where you're signed in to this portal."
          checked={false}
          disabled
          onChange={() => {}}
        />
        <ToggleRow
          id="set-referral-countRepeatClicks"
          label="Count repeat clicks"
          description="Count every click, not just the first from each visitor."
          checked={false}
          disabled
          onChange={() => {}}
        />
      </SettingsCard>

      <NotAvailable>
        Default link pages and your own tracking choices can't be set yet. Every partner's clicks
        are counted with the rules below.
      </NotAvailable>

      {rules ? (
        <SetByTst
          title="Attribution rules"
          items={[
            { label: "Attribution window", value: days(rules.attributionDays) },
            { label: "Attribution", value: "Last valid click" },
            {
              label: "Repeat clicks",
              value: `Counted once per ${Math.round(rules.clickDedupeMinutes / 60)} h`,
            },
            { label: "Referral parameter", value: "?ref=YOURCODE" },
          ]}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Payout preferences — payouts are requested from the Payouts page; there's no auto-payout.
// ---------------------------------------------------------------------------

export function PayoutSection() {
  const rules = useProgrammeRules().data;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="aff-payout-method"
        icon={<Building2 className="size-4" />}
        title="Payout preferences"
        description="Where payouts go and how you hear about them."
      >
        <SettingRow
          id="set-payout-method"
          label="Preferred payout method"
          description="You choose the account each time you request a payout."
        >
          <SelectControl
            id="set-payout-method"
            value="each"
            options={[{ value: "each", label: "Chosen for each request" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
        <SettingRow
          id="set-payout-notifyBy"
          label="Tell me when a payout is sent by"
          description="Payout updates reach you as notifications in the portal."
        >
          <SelectControl
            id="set-payout-notifyBy"
            value="portal"
            options={[{ value: "portal", label: "Portal notification" }]}
            onChange={() => {}}
            disabled
          />
        </SettingRow>
      </SettingsCard>

      <NotAvailable>
        Automatic payouts, a saved default method and SMS or email payout alerts aren't offered yet.
        Payout notifications can be turned on or off in{" "}
        <Link
          to="/affiliate/settings"
          search={{ section: "notifications" }}
          className="font-medium text-primary hover:underline"
        >
          Notifications
        </Link>
        .
      </NotAvailable>

      {rules ? (
        <SetByTst
          title="Payout rules"
          items={[
            { label: "Minimum payout", value: formatCurrency(rules.payoutMin) },
            { label: "Maximum payout", value: formatCurrency(rules.payoutMax) },
            { label: "Validation period", value: days(rules.commissionValidationDays) },
            { label: "Currency", value: rules.currency },
          ]}
        />
      ) : null}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <CalendarClock className="size-3.5" />
        Request a payout any time from the{" "}
        <Link to="/affiliate/payouts" className="font-medium text-primary hover:underline">
          Payouts
        </Link>{" "}
        page.
      </p>
    </div>
  );
}
