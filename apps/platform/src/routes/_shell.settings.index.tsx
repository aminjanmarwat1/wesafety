import { useCallback, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BadgePercent,
  Building2,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Gift,
  Globe,
  Image as ImageIcon,
  Lock,
  Palette,
  ShieldCheck,
  Sliders,
  Webhook,
} from "lucide-react";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { StatCard } from "@/components/common/StatCard";
import { ErrorState } from "@/components/common/states";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AccountSecurity } from "@/components/account/AccountSecurity";
import { NotificationsSection } from "@/components/admin/settings/NotificationSettings";
import {
  ManagedCard,
  NotAvailable,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "@/components/admin/settings/SettingsBits";
import type { PlatformSettings } from "@/api/settings";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { usePlatformSettings } from "@/hooks/useAccountSettings";
import { MailSettingsPanel } from "@/components/super-admin/settings/MailSettingsPanel";
import { PlatformMfaSettings } from "@/components/super-admin/settings/PlatformMfaSettings";
import {
  PlatformAccessSettings,
  PlatformIdentitySettings,
  PlatformMaintenanceSettings,
} from "@/components/super-admin/settings/PlatformSettingsForms";
import { formatCurrency } from "@/lib/format";
import type { RawSearch } from "@/lib/adminSearch";

/**
 * Super Admin Settings. The password, session and sign-in policy, the registration switches and
 * the organisation identity are edited here (saved and enforced server-side —
 * PlatformSettingsService); the other platform values come from the server configuration
 * (read-only), the module rules are managed on their own pages,
 * and the Notifications / Security tabs are the Super Admin's own account settings. Controls for
 * features the platform doesn't have are disabled.
 */

const TABS = [
  "general",
  "branding",
  "commission",
  "referral",
  "loyalty",
  "payout",
  "notifications",
  "mail",
  "security",
] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_shell/settings/")({
  head: () => ({
    meta: [
      { title: "General Settings — TST Platform" },
      {
        name: "description",
        content: "Platform configuration, programme rules and your own account settings.",
      },
      { property: "og:title", content: "General Settings — TST Platform" },
    ],
  }),
  validateSearch: (search: RawSearch): { tab?: Tab | undefined } => ({
    tab: TABS.find((t) => t === search["tab"]),
  }),
  component: SettingsPage,
});

const noop = () => {};
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

function ReadOnlyValue({ value }: { value: string }) {
  return (
    <p className="flex h-10 items-center rounded-md border border-input bg-muted/40 px-3 text-sm">
      {value}
    </p>
  );
}

function ManageLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to as "/dashboard"}
      className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
    >
      {children}
      <ArrowUpRight className="size-3" />
    </Link>
  );
}

const CONFIG_NOTE =
  "These values come from the API's server configuration (environment). They're shown here for reference and are changed by whoever deploys the platform.";

function passwordSummary(p: PlatformSettings) {
  const pw = p.security.password;
  const rules = [
    pw.upper && "upper",
    pw.lower && "lower",
    pw.number && "number",
    pw.symbol && "symbol",
  ].filter(Boolean);
  return `At least ${pw.minLength} characters${rules.length ? ` · ${rules.join(", ")}` : ""}`;
}

/** What everyone without the editable block sees (the values are still live). */
function ReadOnlyAccess({ p }: { p: PlatformSettings }) {
  return (
    <>
      <SettingsCard
        id="sa-access"
        icon={<ShieldCheck className="size-4" />}
        title="Access & Sign-in Rules"
        description="How accounts sign in and how long sessions last."
      >
        <SettingRow id="sa-password" label="Password policy">
          <ReadOnlyValue value={passwordSummary(p)} />
        </SettingRow>
        <SettingRow id="sa-session" label="Session length">
          <ReadOnlyValue
            value={`${p.security.sessionHours} h (${p.security.rememberDays} days remembered) · ends after ${p.security.idleMinutes} min idle`}
          />
        </SettingRow>
        <SettingRow id="sa-lockout" label="Failed sign-ins">
          <ReadOnlyValue
            value={`${p.security.maxFailedSignIns} tries, then a ${p.security.lockoutMinutes}-minute lockout`}
          />
        </SettingRow>
        <ToggleRow
          id="sa-learnerRegistration"
          label="Learner self-registration"
          description="Learners can create an account from the public sign-up page."
          checked={p.general.learnerRegistration}
          disabled
          onChange={noop}
          lockedNote="Changed by a Super Admin."
        />
        <ToggleRow
          id="sa-affiliateApplications"
          label="Public partner applications"
          description="Affiliates apply publicly; staff approve them in Affiliates."
          checked={p.general.affiliateApplications}
          disabled
          onChange={noop}
          lockedNote="Changed by a Super Admin — applications wait for approval."
        />
        <ToggleRow
          id="sa-enforceMfa"
          label="Mandatory 2FA for staff accounts"
          checked={p.security.twoFactor}
          disabled
          onChange={noop}
          lockedNote="Changed by a verified Super Admin."
        />
        <ToggleRow
          id="sa-maintenance"
          label="System maintenance mode"
          checked={p.general.maintenance}
          disabled
          onChange={noop}
          lockedNote="Only a Super Admin can change maintenance mode."
        />
      </SettingsCard>

      <SettingsCard
        id="sa-identity"
        icon={<Building2 className="size-4" />}
        title="Organization & Platform Identity"
        description="Organisation details and the support contact shown to users."
      >
        <SettingRow id="sa-platformName" label="Platform Display Name">
          <ReadOnlyValue value={p.identity.platformName} />
        </SettingRow>
      </SettingsCard>
      <NotAvailable>Only a Super Admin can change these. {CONFIG_NOTE}</NotAvailable>
    </>
  );
}

function GeneralPanel({ p }: { p: PlatformSettings }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="System Status"
          value="Live"
          changeLabel={`Environment: ${p.general.environment}`}
          icon={<CheckCircle2 className="size-4 text-emerald-600" />}
        />
        <StatCard
          label="Base Currency"
          value={p.general.currency}
          changeLabel="Wallets and ledgers"
          icon={<Coins className="size-4 text-amber-500" />}
        />
        <StatCard
          label="Operating Timezone"
          value={p.general.timezone}
          changeLabel="Business days and reports"
          icon={<Clock className="size-4 text-blue-500" />}
        />
        <StatCard
          label="Sign-in Security"
          value={`${p.security.password.minLength}+ char passwords`}
          changeLabel={`Locked after ${p.security.maxFailedSignIns} failed tries`}
          icon={<Lock className="size-4 text-purple-600" />}
        />
      </div>

      <SettingsCard
        id="sa-regional"
        icon={<Globe className="size-4" />}
        title="Regional & Localization"
        description="Currency and the business time zone used for dates and reports."
      >
        <SettingRow id="sa-currency" label="Primary Currency">
          <ReadOnlyValue value={p.general.currency} />
        </SettingRow>
        <SettingRow id="sa-timezone" label="Operating Timezone">
          <ReadOnlyValue value={p.general.timezone} />
        </SettingRow>
      </SettingsCard>

      {p.editable ? (
        <>
          <PlatformAccessSettings ed={p.editable} />
          <PlatformMfaSettings ed={p.editable} />
          <PlatformMaintenanceSettings ed={p.editable} />
          <PlatformIdentitySettings ed={p.editable} />
          <NotAvailable>
            The production URL, the time zone, the currency and SMS delivery are part of the server
            configuration. {CONFIG_NOTE} Email is set up on the Mail tab.
          </NotAvailable>
        </>
      ) : (
        <ReadOnlyAccess p={p} />
      )}
    </div>
  );
}

function BrandingPanel() {
  return (
    <div className="space-y-6">
      <SettingsCard
        id="sa-logos"
        icon={<ImageIcon className="size-4" />}
        title="Logos & Iconography"
        description="The organisation logo and browser favicon."
      >
        <SettingRow id="sa-logo" label="Primary Platform Logo">
          <ReadOnlyValue value="Built into the app" />
        </SettingRow>
        <SettingRow id="sa-favicon" label="Browser Favicon">
          <ReadOnlyValue value="Built into the app" />
        </SettingRow>
      </SettingsCard>
      <SettingsCard
        id="sa-palette"
        icon={<Palette className="size-4" />}
        title="Color Palette & Theme"
        description="Buttons, active indicators and highlights."
      >
        <SettingRow id="sa-theme" label="Theme">
          <ReadOnlyValue value="TST default theme" />
        </SettingRow>
      </SettingsCard>
      <NotAvailable>
        White-labelling — uploading logos, choosing colours and changing portal text — isn't
        supported yet. The brand is part of the app itself.
      </NotAvailable>
    </div>
  );
}

function CommissionPanel({ p }: { p: PlatformSettings }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Affiliate Default Rate"
          value={`${p.commissions.defaultRate}%`}
          changeLabel="When no rule applies"
          icon={<BadgePercent className="size-4 text-amber-500" />}
        />
        <StatCard
          label="Sales Agent Default"
          value={`${p.sales.defaultRate}%`}
          changeLabel={`Allowed ${p.sales.minRate}–${p.sales.maxRate}%`}
          icon={<BadgePercent className="size-4 text-cyan-600" />}
        />
        <StatCard
          label="Validation Period"
          value={days(p.commissions.validationDays)}
          changeLabel={`Sales: ${days(p.sales.validationDays)}`}
          icon={<Clock className="size-4 text-blue-500" />}
        />
        <StatCard
          label="Min Payout"
          value={formatCurrency(p.payouts.minAmount)}
          changeLabel="Wallet payout threshold"
          icon={<Coins className="size-4 text-emerald-600" />}
        />
      </div>
      <ManagedCard
        title="Commission programme"
        items={[
          { label: "Affiliate default rate", value: `${p.commissions.defaultRate}%` },
          { label: "Admin limit — affiliate rate", value: `Up to ${p.commissions.adminMaxRate}%` },
          {
            label: "Admin limit — flat-fee rules",
            value: `Up to ${formatCurrency(p.commissions.adminMaxFixed)}`,
          },
          { label: "Sales agent default rate", value: `${p.sales.defaultRate}%` },
          { label: "Admin limit — agent rate", value: `Up to ${p.sales.adminMaxRate}%` },
          { label: "Sales refund window", value: days(p.sales.refundWindowDays) },
        ]}
        note={
          <>
            Course, category and affiliate rates are real rules managed in{" "}
            <ManageLink to="/commissions">Commissions</ManageLink>. {CONFIG_NOTE}
          </>
        }
      />
      <SettingsCard
        id="sa-tier2"
        icon={<Sliders className="size-4" />}
        title="Tier-2 Sub-Affiliate Network Overrides"
        description="Royalties for affiliates who recruit other affiliates."
      >
        <ToggleRow
          id="sa-tier2Enabled"
          label="Enable 2-Tier Sub-Affiliate Royalties"
          checked={false}
          disabled
          onChange={noop}
          lockedNote="Not available yet — the programme pays one level of commission."
        />
      </SettingsCard>
    </div>
  );
}

function ReferralPanel({ p }: { p: PlatformSettings }) {
  return (
    <div className="space-y-6">
      <ManagedCard
        title="Tracking & Attribution Policy"
        items={[
          { label: "Attribution window", value: days(p.commissions.attributionDays) },
          { label: "Attribution model", value: "Last valid click" },
          {
            label: "Repeat clicks",
            value: `Counted once per ${Math.round(p.commissions.clickDedupeMinutes / 60)} h`,
          },
        ]}
        note={
          <>
            Referrals are tracked in <ManageLink to="/referrals">Referrals</ManageLink>.{" "}
            {CONFIG_NOTE}
          </>
        }
      />
      <SettingsCard
        id="sa-student-referrals"
        icon={<Gift className="size-4" />}
        title="Student-to-Student Referral Incentives"
        description="Rewards for learners who refer other learners."
      >
        <ToggleRow
          id="sa-studentReferrals"
          label="Reward referring learners"
          checked={false}
          disabled
          onChange={noop}
          lockedNote="Not available yet — referrals are an affiliate programme."
        />
        <ToggleRow
          id="sa-phoneOtp"
          label="Require a verified mobile number (SMS OTP)"
          checked={false}
          disabled
          onChange={noop}
          lockedNote="Not available yet — the platform doesn't send SMS."
        />
      </SettingsCard>
    </div>
  );
}

function LoyaltyPanel({ p }: { p: PlatformSettings }) {
  return (
    <div className="space-y-6">
      <ManagedCard
        title="Loyalty programme"
        items={[
          { label: "Point value", value: `1 point = ${formatCurrency(p.loyalty.pointValuePkr)}` },
          { label: "Points expire after", value: `${p.loyalty.expiryMonths} months inactive` },
          {
            label: "Admin adjustment limit",
            value: `${p.loyalty.adminAdjustLimit.toLocaleString("en-US")} points`,
          },
          {
            label: "Admin reward price limit",
            value: `${p.loyalty.adminRewardLimit.toLocaleString("en-US")} points`,
          },
        ]}
        note={
          <>
            Earning rules, rewards and redemption rules are real and managed in{" "}
            <ManageLink to="/loyalty/points">Loyalty points</ManageLink> and{" "}
            <ManageLink to="/loyalty/rewards">Rewards</ManageLink>. {CONFIG_NOTE}
          </>
        }
      />
    </div>
  );
}

function PayoutPanel({ p }: { p: PlatformSettings }) {
  return (
    <div className="space-y-6">
      <ManagedCard
        title="Withdrawal Limits"
        items={[
          { label: "Minimum payout", value: formatCurrency(p.payouts.minAmount) },
          { label: "Maximum single payout", value: formatCurrency(p.payouts.maxAmount) },
          { label: "Currency", value: p.general.currency },
          { label: "Schedule", value: "On request (no batch runs)" },
        ]}
        note={
          <>
            Payout requests are reviewed and paid in <ManageLink to="/payouts">Payouts</ManageLink>.{" "}
            {CONFIG_NOTE}
          </>
        }
      />
      <SettingsCard
        id="sa-rails"
        icon={<CreditCard className="size-4" />}
        title="Disbursal Gateways & Tax Withholding"
        description="Automatic transfers and tax deduction."
      >
        <ToggleRow
          id="sa-gateways"
          label="Automatic bank / mobile-wallet transfers"
          checked={false}
          disabled
          onChange={noop}
          lockedNote="Not available yet — payouts are paid outside the platform and recorded by Finance."
        />
        <ToggleRow
          id="sa-tax"
          label="Automatic tax withholding"
          checked={false}
          disabled
          onChange={noop}
          lockedNote="Not available yet."
        />
      </SettingsCard>
    </div>
  );
}

function NotificationsPanel() {
  const q = useAdminSettings();
  const onDirtyChange = useCallback(noop, []);
  return (
    <div className="space-y-6">
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState title="We couldn't load your notification settings" onRetry={q.refetch} />
        </div>
      ) : !q.data ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : (
        <NotificationsSection view={q.data} onDirtyChange={onDirtyChange} />
      )}
      <SettingsCard
        id="sa-webhooks"
        icon={<Webhook className="size-4" />}
        title="Developer Webhooks & SMS"
        description="Forwarding events to other systems."
      >
        <ToggleRow
          id="sa-webhook"
          label="HTTPS webhooks"
          checked={false}
          disabled
          onChange={noop}
          lockedNote="Not available yet — the platform has no outgoing webhooks."
        />
        <ToggleRow
          id="sa-sms"
          label="SMS & WhatsApp alerts"
          checked={false}
          disabled
          onChange={noop}
          lockedNote="Not available yet — the platform doesn't send SMS."
        />
      </SettingsCard>
    </div>
  );
}

function SettingsPage() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [active, setActive] = useState<Tab>(tab ?? "general");
  const platform = usePlatformSettings();
  const p = platform.data;
  const select = (t: string) => {
    setActive(t as Tab);
    void navigate({ search: { tab: t === "general" ? undefined : (t as Tab) }, replace: true });
  };
  const needsPlatform = !["branding", "notifications", "mail", "security"].includes(active);

  return (
    <PageContainer>
      <PageHeader
        title="General Settings"
        description="Platform configuration, programme rules and your own account settings."
        actions={
          <Link
            to="/lms"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input px-3 text-sm font-medium hover:bg-surface"
          >
            LMS Integration
            <ArrowUpRight className="size-3.5" />
          </Link>
        }
      />

      <Tabs value={active} onValueChange={select}>
        <div className="max-w-full overflow-x-auto">
          <TabsList>
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="branding">Branding</TabsTrigger>
            <TabsTrigger value="commission">Commission Settings</TabsTrigger>
            <TabsTrigger value="referral">Referral Settings</TabsTrigger>
            <TabsTrigger value="loyalty">Loyalty Settings</TabsTrigger>
            <TabsTrigger value="payout">Payout Settings</TabsTrigger>
            <TabsTrigger value="notifications">Notification Settings</TabsTrigger>
            <TabsTrigger value="mail">Mail</TabsTrigger>
            <TabsTrigger value="security">Security</TabsTrigger>
          </TabsList>
        </div>

        {needsPlatform && platform.error ? (
          <div className="mt-4 rounded-xl border border-border bg-card py-10">
            <ErrorState title="We couldn't load the platform settings" onRetry={platform.refetch} />
          </div>
        ) : needsPlatform && !p ? (
          <Skeleton className="mt-4 h-80 rounded-xl" />
        ) : null}

        <TabsContent value="general">{p ? <GeneralPanel p={p} /> : null}</TabsContent>
        <TabsContent value="branding">
          <BrandingPanel />
        </TabsContent>
        <TabsContent value="commission">{p ? <CommissionPanel p={p} /> : null}</TabsContent>
        <TabsContent value="referral">{p ? <ReferralPanel p={p} /> : null}</TabsContent>
        <TabsContent value="loyalty">{p ? <LoyaltyPanel p={p} /> : null}</TabsContent>
        <TabsContent value="payout">{p ? <PayoutPanel p={p} /> : null}</TabsContent>
        <TabsContent value="notifications">
          <NotificationsPanel />
        </TabsContent>
        <TabsContent value="mail">
          <MailSettingsPanel />
        </TabsContent>
        <TabsContent value="security">
          <AccountSecurity accountLabel="Super Admin account" showHistory />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}
