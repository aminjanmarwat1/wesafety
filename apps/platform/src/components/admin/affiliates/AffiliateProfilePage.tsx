import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  Calendar,
  CircleCheck,
  Copy,
  Mail,
  MapPin,
  MoreHorizontal,
  Percent,
  Phone,
  Power,
  RotateCcw,
  UserX,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useAffiliateDetail } from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber } from "@/lib/format";
import { AFFILIATE_STATUS } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { formatDay } from "../students/studentMeta";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { AffiliateAvatar, RateText, ToneBadge } from "./AffiliateBits";
import {
  ActivityTab,
  CommissionsTab,
  LinksTab,
  MaterialsTab,
  OrdersTab,
  OverviewTab,
  PerformanceTab,
  ReferralsTab,
} from "./AffiliateProfileTabs";
import { targetOf } from "./AffiliatesTable";
import { PROFILE_TABS, TAB_LABELS, formatRate, type AffiliateTab } from "./affiliateMeta";
import { useAffiliateActions, type AffiliateAction } from "./useAffiliateActions";

function AffiliateNotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<UserX className="size-5" />}
        title="Affiliate not found"
        description={`There's no affiliate with ID ${id}.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/affiliates">Back to all affiliates</Link>
          </Button>
        }
      />
    </div>
  );
}

/** One affiliate from MySQL: profile, links, referrals, attributed orders and activity. */
export function AffiliateProfilePage({
  id,
  tab,
  onTabChange,
}: {
  id: string;
  tab: AffiliateTab;
  onTabChange: (tab: AffiliateTab) => void;
}) {
  const profile = useAffiliateDetail(id);
  useBreadcrumbLabel(id, profile.data?.affiliate.name);
  const actions = useAffiliateActions(profile.data?.adminMaxRate);

  if (profile.loading) {
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-10 w-full max-w-2xl rounded-lg" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </PageContainer>
    );
  }
  if (profile.notFound || (!profile.error && !profile.data)) {
    return (
      <PageContainer>
        <AffiliateNotFound id={id} />
      </PageContainer>
    );
  }
  if (profile.error || !profile.data) {
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={profile.refetch} />
        </div>
      </PageContainer>
    );
  }

  const data = profile.data;
  const { affiliate, metrics, can } = data;
  const lifetime = metrics.lifetime;
  const status = AFFILIATE_STATUS[affiliate.status];
  const act = (action: AffiliateAction) => actions.run(action, targetOf(affiliate));
  const counts: Partial<Record<AffiliateTab, number>> = {
    links: data.links.length,
    referrals: data.referrals.length,
    orders: data.orders.length,
  };

  return (
    <PageContainer>
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <AffiliateAvatar id={affiliate.id} name={affiliate.name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                  {affiliate.name}
                </h1>
                <ToneBadge tone={status.tone} label={status.label} />
                {affiliate.tier ? (
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">
                    {affiliate.tier}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                {affiliate.id} · code{" "}
                <span className="font-semibold text-foreground">{affiliate.code}</span>
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Mail className="size-3.5 shrink-0" />
                  <span className="truncate">{affiliate.email}</span>
                </span>
                {affiliate.phone ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="size-3.5" />
                    {affiliate.phone}
                  </span>
                ) : null}
                {affiliate.city ? (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="size-3.5" />
                    {affiliate.city}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="size-3.5" />
                  Joined {formatDay(affiliate.joinedAt)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Percent className="size-3.5" />
                  <RateText rate={affiliate.commissionRate} />
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/affiliates">
                <ArrowLeft className="size-4" />
                All affiliates
              </Link>
            </Button>
            {can.approve && affiliate.status === "pending" ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => act("reject")}
                >
                  <XCircle className="size-4" />
                  Reject
                </Button>
                <Button size="sm" onClick={() => act("approve")}>
                  <CircleCheck className="size-4" />
                  Approve
                </Button>
              </>
            ) : null}
            {can.approve && affiliate.status === "rejected" ? (
              <Button size="sm" onClick={() => act("approve")}>
                <CircleCheck className="size-4" />
                Approve
              </Button>
            ) : null}
            {can.suspend &&
            (affiliate.status === "suspended" || affiliate.status === "inactive") ? (
              <Button size="sm" onClick={() => act("reactivate")}>
                <RotateCcw className="size-4" />
                Reactivate
              </Button>
            ) : null}
            {affiliate.status === "active" ? (
              <Button size="sm" variant="outline" onClick={() => act("copyLink")}>
                <Copy className="size-4" />
                Copy link
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-9" aria-label="More actions">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  onSelect={() => act("copyLink")}
                  disabled={affiliate.status !== "active"}
                >
                  <Copy className="size-4" />
                  Copy referral link
                </DropdownMenuItem>
                {can.edit && (affiliate.status === "active" || affiliate.status === "pending") ? (
                  <DropdownMenuItem onSelect={() => act("rate")}>
                    <Percent className="size-4" />
                    Change commission rate
                  </DropdownMenuItem>
                ) : null}
                {can.suspend && affiliate.status === "active" ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => act("suspend")}
                      className="text-destructive focus:text-destructive"
                    >
                      <Ban className="size-4" />
                      Suspend affiliate
                    </DropdownMenuItem>
                  </>
                ) : null}
                {can.deactivate &&
                affiliate.status !== "inactive" &&
                affiliate.status !== "rejected" ? (
                  <DropdownMenuItem
                    onSelect={() => act("deactivate")}
                    className="text-destructive focus:text-destructive"
                  >
                    <Power className="size-4" />
                    Deactivate
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-border pt-5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Clicks", value: formatNumber(lifetime.clicks) },
            { label: "Leads", value: formatNumber(lifetime.leads) },
            { label: "Sign-ups", value: formatNumber(lifetime.signups) },
            {
              label: "Conversions",
              value: formatNumber(lifetime.conversions),
              sub: lifetime.signups ? formatRate(lifetime.conversionRate) : null,
            },
            { label: "Revenue", value: formatCurrency(lifetime.revenue, { compact: true }) },
            { label: "Commission", value: "Pending", pending: true },
          ].map((stat) => (
            <div key={stat.label}>
              <p
                className={cn(
                  "tabular text-lg font-semibold",
                  "pending" in stat ? "text-muted-foreground" : "text-foreground",
                )}
              >
                {stat.value}
                {"sub" in stat && stat.sub ? (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {stat.sub}
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {stat.label}
                {"pending" in stat ? " · calculation pending" : " · all time"}
              </p>
            </div>
          ))}
        </div>
      </section>

      <div
        role="tablist"
        aria-label="Affiliate sections"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
      >
        {PROFILE_TABS.map((key) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`tab-${key}`}
              aria-selected={active}
              aria-controls={`panel-${key}`}
              onClick={() => onTabChange(key)}
              onKeyDown={(event) => {
                const index = PROFILE_TABS.indexOf(key);
                const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                if (!delta) return;
                const next =
                  PROFILE_TABS[(index + delta + PROFILE_TABS.length) % PROFILE_TABS.length]!;
                onTabChange(next);
                document.getElementById(`tab-${next}`)?.focus();
              }}
              tabIndex={active ? 0 : -1}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {TAB_LABELS[key]}
              {counts[key] !== undefined ? (
                <span className="ml-1.5 text-xs text-muted-foreground">{counts[key]}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "overview" ? (
          <OverviewTab profile={data} onAction={act} onTab={onTabChange} />
        ) : null}
        {tab === "performance" ? <PerformanceTab id={affiliate.id} /> : null}
        {tab === "links" ? <LinksTab profile={data} /> : null}
        {tab === "referrals" ? <ReferralsTab profile={data} /> : null}
        {tab === "orders" ? <OrdersTab profile={data} /> : null}
        {tab === "commissions" ? <CommissionsTab profile={data} /> : null}
        {tab === "materials" ? <MaterialsTab profile={data} /> : null}
        {tab === "activity" ? <ActivityTab profile={data} /> : null}
      </div>

      {actions.dialogs}
    </PageContainer>
  );
}
