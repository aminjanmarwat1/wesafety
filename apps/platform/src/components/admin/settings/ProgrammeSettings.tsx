import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Award, Coins, Flag, ListChecks, ShieldAlert } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { usePlatformSettings } from "@/hooks/useAccountSettings";
import { formatCurrency } from "@/lib/format";
import type { SectionProps } from "./PersonalSettings";
import {
  ManagedCard,
  NotAvailable,
  NumberInput,
  SelectControl,
  SettingRow,
  SettingsCard,
  ToggleRow,
} from "./SettingsBits";

/**
 * Programme preferences. Nothing in the panel reads personal programme preferences yet, so these
 * controls are disabled and nothing is saved for them; the limits shown are the ones the API
 * enforces (server configuration).
 */

const n = (v: number) => v.toLocaleString("en-US");
const noop = () => {};

function InlineLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to as "/admin/dashboard"}
      className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
    >
      {children}
      <ArrowUpRight className="size-3" />
    </Link>
  );
}

function Limits() {
  return <Skeleton className="h-32 rounded-xl" />;
}

// ---------------------------------------------------------------------------
// Commissions
// ---------------------------------------------------------------------------

export function CommissionsSection(_props: SectionProps) {
  const query = usePlatformSettings();
  if (query.error)
    return <ErrorState title="We couldn't load programme settings" onRetry={query.refetch} />;
  if (query.loading || !query.data) return <Limits />;
  const p = query.data;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="commission-defaults"
        icon={<Coins className="size-4" />}
        title="Defaults for new commission rules"
        description="New rules start empty — you set the rate on each rule."
      >
        <SettingRow id="set-commission-defaultAffiliateRate" label="Affiliate rate">
          <NumberInput
            id="set-commission-defaultAffiliateRate"
            value={p?.commissions.defaultRate ?? 0}
            suffix="%"
            disabled
            onChange={noop}
          />
        </SettingRow>
        <SettingRow id="set-commission-defaultAgentRate" label="Sales agent rate">
          <NumberInput
            id="set-commission-defaultAgentRate"
            value={p?.sales.defaultRate ?? 0}
            suffix="%"
            disabled
            onChange={noop}
          />
        </SettingRow>
      </SettingsCard>

      <SettingsCard
        id="commission-review"
        icon={<Flag className="size-4" />}
        title="Reviewing commissions"
        description="Safeguards while you approve and reject commissions."
      >
        <SettingRow id="set-commission-flagAbove" label="Flag large commissions">
          <NumberInput
            id="set-commission-flagAbove"
            value={0}
            prefix="PKR"
            grouped
            disabled
            onChange={noop}
          />
        </SettingRow>
        <ToggleRow
          id="set-commission-notifyAvailable"
          label="Notify me when commissions become available"
          checked={false}
          disabled
          onChange={noop}
        />
      </SettingsCard>

      <NotAvailable>
        Personal commission defaults and review alerts aren't supported yet. The rates shown are the
        programme defaults used when no rule applies; financial notifications are set in{" "}
        <InlineLink to="/admin/settings?section=notifications">Notifications</InlineLink>.
      </NotAvailable>

      {p ? (
        <ManagedCard
          title="Your commission limits"
          items={[
            { label: "Affiliate rate", value: `Up to ${p.commissions.adminMaxRate}%` },
            { label: "Sales agent rate", value: `Up to ${p.sales.adminMaxRate}%` },
            {
              label: "Flat-fee rules",
              value: `Up to ${formatCurrency(p.commissions.adminMaxFixed)}`,
            },
            { label: "Validation period", value: `${p.commissions.validationDays} days` },
          ]}
          note={
            <>
              Rules above these need a Super Admin. Manage rules in{" "}
              <InlineLink to="/admin/commissions/rules">Commission rules</InlineLink>.
            </>
          }
        />
      ) : (
        <Limits />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Referrals
// ---------------------------------------------------------------------------

export function ReferralsSection(_props: SectionProps) {
  const query = usePlatformSettings();
  if (query.error)
    return <ErrorState title="We couldn't load programme settings" onRetry={query.refetch} />;
  if (query.loading || !query.data) return <Limits />;
  const p = query.data;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="referral-queue"
        icon={<ListChecks className="size-4" />}
        title="Review queue"
        description="How pending referrals are lined up for you."
      >
        <SettingRow id="set-referral-reviewOrder" label="Show first">
          <SelectControl
            id="set-referral-reviewOrder"
            value="newest"
            options={[{ value: "newest", label: "Newest first" }]}
            onChange={noop}
            disabled
          />
        </SettingRow>
        <SettingRow id="set-referral-remindAfterDays" label="Remind me about waiting referrals">
          <SelectControl
            id="set-referral-remindAfterDays"
            value="off"
            options={[{ value: "off", label: "No reminders" }]}
            onChange={noop}
            disabled
          />
        </SettingRow>
      </SettingsCard>

      <SettingsCard
        id="referral-checks"
        icon={<ShieldAlert className="size-4" />}
        title="Checks and alerts"
        description="Catch self-referrals and follow conversions."
      >
        <ToggleRow
          id="set-referral-flagSharedContact"
          label="Flag possible self-referrals"
          checked={false}
          disabled
          onChange={noop}
        />
        <ToggleRow
          id="set-referral-notifyConversions"
          label="Notify me when a referral converts"
          checked={false}
          disabled
          onChange={noop}
        />
      </SettingsCard>

      <NotAvailable>
        A personal referral queue order, reminders and self-referral flags aren't supported yet.
      </NotAvailable>

      {p ? (
        <ManagedCard
          title="Referral attribution"
          items={[
            { label: "Attribution window", value: `${p.commissions.attributionDays} days` },
            { label: "Attribution", value: "Last valid click" },
            {
              label: "Repeat clicks",
              value: `Counted once per ${Math.round(p.commissions.clickDedupeMinutes / 60)} h`,
            },
          ]}
          note="Set in the server configuration for every affiliate."
        />
      ) : (
        <Limits />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Loyalty
// ---------------------------------------------------------------------------

export function LoyaltySection(_props: SectionProps) {
  const query = usePlatformSettings();
  if (query.error)
    return <ErrorState title="We couldn't load programme settings" onRetry={query.refetch} />;
  if (query.loading || !query.data) return <Limits />;
  const p = query.data;
  return (
    <div className="space-y-5">
      <SettingsCard
        id="loyalty-adjust"
        icon={<Award className="size-4" />}
        title="Points adjustments"
        description="A safety net before you add or remove points."
      >
        <SettingRow id="set-loyalty-adjustWarnAbove" label="Ask me to confirm adjustments above">
          <NumberInput
            id="set-loyalty-adjustWarnAbove"
            value={0}
            suffix="points"
            grouped
            disabled
            onChange={noop}
          />
        </SettingRow>
        <ToggleRow
          id="set-loyalty-showPkrValue"
          label="Show the PKR value next to points"
          checked={false}
          disabled
          onChange={noop}
        />
      </SettingsCard>

      <SettingsCard
        id="loyalty-redemptions"
        icon={<ListChecks className="size-4" />}
        title="Redemptions"
        description="Keep reward requests moving."
      >
        <SettingRow id="set-loyalty-defaultRedemptionView" label="Open redemptions on">
          <SelectControl
            id="set-loyalty-defaultRedemptionView"
            value="all"
            options={[{ value: "all", label: "All redemptions" }]}
            onChange={noop}
            disabled
          />
        </SettingRow>
        <ToggleRow
          id="set-loyalty-notifyPending"
          label="Notify me about new redemption requests"
          checked={false}
          disabled
          onChange={noop}
        />
      </SettingsCard>

      <NotAvailable>
        Personal loyalty safeguards and redemption reminders aren't supported yet.
      </NotAvailable>

      {p ? (
        <ManagedCard
          title="Loyalty programme"
          items={[
            { label: "Point value", value: `1 point = ${formatCurrency(p.loyalty.pointValuePkr)}` },
            { label: "Points expire after", value: `${p.loyalty.expiryMonths} months` },
            { label: "Your adjustment limit", value: `${n(p.loyalty.adminAdjustLimit)} points` },
            { label: "Your reward price limit", value: `${n(p.loyalty.adminRewardLimit)} points` },
          ]}
          note={
            <>
              Earning and redemption rules are managed in{" "}
              <InlineLink to="/admin/loyalty/points/rules">Earning rules</InlineLink> and{" "}
              <InlineLink to="/admin/loyalty/rewards/rules">Reward rules</InlineLink>.
            </>
          }
        />
      ) : (
        <Limits />
      )}
    </div>
  );
}
