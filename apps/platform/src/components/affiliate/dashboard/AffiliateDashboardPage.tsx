import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  BarChart3,
  ChevronRight,
  Coins,
  Copy,
  Link2,
  ListChecks,
  MousePointerClick,
  Percent,
  Plus,
  Receipt,
  ShoppingCart,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { referralUrl } from "@/api/affiliates";
import { changeOf, rangeLabel, useMyAffiliate, useMyPerformance } from "@/hooks/useAffiliates";
import { useMyWallet } from "@/hooks/useWallet";
import { money } from "../../admin/wallets/walletMeta";
import { formatCurrency, formatNumber } from "@/lib/format";
import { toChartSeries } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import type { AffiliateRange } from "@/lib/affiliatePortal";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import {
  ChartCard,
  ClicksConversionsChart,
  CommissionChart,
  Legend,
  RevenueChart,
} from "./AffiliateCharts";
import { ReferralLinkDrawer } from "../links/ReferralLinkDrawer";
import { AffiliateRangeFilter } from "./AffiliateRangeFilter";
import { ReferralsTable, TableCard, TopLinksTable } from "./AffiliateTables";
import { comparisonHint, copyLink } from "./affiliateMeta";

function QuickAction({
  icon,
  label,
  description,
  onClick,
  primary = false,
}: {
  icon: ReactNode;
  label: string;
  description: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left outline-none transition-colors duration-150 hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring/30"
    >
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full [&_svg]:size-4",
          primary ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-subtle-foreground transition-transform duration-150 group-hover:translate-x-0.5" />
    </button>
  );
}

/** The affiliate's own results from MySQL: real commissions and the real wallet balance. */
export function AffiliateDashboardPage({
  range,
  onRangeChange,
}: {
  range: AffiliateRange;
  onRangeChange: (range: AffiliateRange) => void;
}) {
  const q = useMyPerformance(range);
  const me = useMyAffiliate();
  const wallet = useMyWallet();
  const navigate = useNavigate();
  const d = q.data;
  const t = d?.totals;
  const p = d?.previous;
  const [linkOpen, setLinkOpen] = useState(false);
  const hint = comparisonHint(range.preset);
  const label = rangeLabel(range);
  const series = toChartSeries(d?.series ?? []);
  const defaultLink = me.data?.defaultLink ?? null;
  const suspended = me.data?.affiliate.status === "suspended";

  if (q.error)
    return (
      <PageContainer>
        <PageHeader
          title="Dashboard"
          description="Track your referrals, conversions and earnings."
        />
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your dashboard"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      </PageContainer>
    );

  const kpi = (value: number | undefined, prev: number | undefined) =>
    range.preset === "today" || t === undefined
      ? undefined
      : (changeOf(value ?? 0, prev ?? 0) ?? undefined);

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description="Track your referrals, conversions and earnings."
        actions={<AffiliateRangeFilter value={range} onChange={onRangeChange} />}
      />

      {suspended ? (
        <p
          role="status"
          className="mb-5 rounded-lg border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm text-destructive"
        >
          Your affiliate account is suspended
          {me.data?.affiliate.statusReason ? ` — ${me.data.affiliate.statusReason}` : ""}. Your
          links don't attribute new referrals until TST reactivates your account.
        </p>
      ) : null}

      <div className="space-y-6" aria-busy={q.fetching}>
        <section
          aria-label="Performance"
          className="mb-4 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4"
        >
          <AdminKpiCard
            label="Referral Clicks"
            value={formatNumber(t?.clicks ?? 0)}
            change={kpi(t?.clicks, p?.clicks)}
            hint={hint}
            icon={<MousePointerClick className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
          <AdminKpiCard
            label="Leads"
            value={formatNumber(t?.leads ?? 0)}
            change={kpi(t?.leads, p?.leads)}
            hint={hint}
            icon={<UserPlus className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
          <AdminKpiCard
            label="Registered Learners"
            value={formatNumber(t?.signups ?? 0)}
            change={kpi(t?.signups, p?.signups)}
            hint={hint}
            icon={<Users className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
          <AdminKpiCard
            label="Conversions"
            value={formatNumber(t?.conversions ?? 0)}
            change={kpi(t?.conversions, p?.conversions)}
            hint={hint}
            icon={<Receipt className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
          <AdminKpiCard
            label="Conversion Rate"
            value={`${(t?.conversionRate ?? 0).toFixed(1)}%`}
            hint="of registered learners paid"
            icon={<Percent className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
          <AdminKpiCard
            label="Orders"
            value={formatNumber(t?.orders ?? 0)}
            change={kpi(t?.orders, p?.orders)}
            hint={hint}
            icon={<ShoppingCart className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
          <AdminKpiCard
            label="Attributed Revenue"
            value={formatCurrency(t?.revenue ?? 0)}
            change={kpi(t?.revenue, p?.revenue)}
            hint={hint}
            icon={<TrendingUp className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
          <AdminKpiCard
            label="Commission Earned"
            value={formatCurrency(t?.commission.earned ?? 0)}
            change={kpi(t?.commission.earned, p?.commission.earned)}
            hint={`${formatCurrency(t?.commission.pending ?? 0)} pending · ${formatCurrency(t?.commission.available ?? 0)} available`}
            icon={<Coins className="size-4" />}
            loading={q.loading}
            error={q.error}
          />
        </section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <ChartCard
              title="Clicks & Conversions"
              description={`How your links turned visits into sales · ${label}`}
              loading={q.loading}
              legend={
                <Legend
                  items={[
                    { label: "Clicks", color: "var(--color-chart-4)" },
                    { label: "Conversions", color: "var(--color-chart-3)", line: true },
                  ]}
                />
              }
            >
              <ClicksConversionsChart data={series} />
            </ChartCard>
          </div>
          <section
            aria-labelledby="quick-actions-title"
            className="rounded-xl border border-border bg-card p-6"
          >
            <h2 id="quick-actions-title" className="text-[15px] font-semibold">
              Quick actions
            </h2>
            <p className="text-xs text-muted-foreground">
              Your code{" "}
              <span className="font-mono font-semibold text-foreground">
                {me.data?.affiliate.code ?? "…"}
              </span>
              {me.data ? ` · referrals count for ${me.data.attributionDays} days` : ""}
            </p>
            <div className="-mx-2 mt-4 divide-y divide-border/60">
              <QuickAction
                primary
                icon={<Plus className="size-4" />}
                label="Create Referral Link"
                description="A tracked link for a new channel or campaign"
                onClick={() => setLinkOpen(true)}
              />
              <QuickAction
                icon={<Copy className="size-4" />}
                label="Copy My Referral Link"
                description={
                  defaultLink
                    ? referralUrl(defaultLink.path).replace(/^https?:\/\//, "")
                    : "Your default link"
                }
                onClick={() => defaultLink && copyLink(referralUrl(defaultLink.path))}
              />
              <QuickAction
                icon={<ListChecks className="size-4" />}
                label="View Referrals"
                description="Who signed up through you and their status"
                onClick={() => void navigate({ to: "/affiliate/referrals" })}
              />
              <QuickAction
                icon={<BarChart3 className="size-4" />}
                label="View Performance"
                description="Results by link, course and period"
                onClick={() => void navigate({ to: "/affiliate/performance" })}
              />
              <QuickAction
                icon={<Wallet className="size-4" />}
                label="View Wallet"
                description={
                  wallet.error
                    ? "Wallet balance unavailable"
                    : wallet.data
                      ? `${money(wallet.data.wallet.available)} available · ${money(wallet.data.wallet.pending)} pending`
                      : "Loading your balance…"
                }
                onClick={() => void navigate({ to: "/affiliate/wallet" })}
              />
            </div>
          </section>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ChartCard
            title="Commission Earnings"
            description={`Commission earned on paid orders · ${label}`}
            total={formatCurrency(t?.commission.earned ?? 0)}
            loading={q.loading}
            legend={
              <Link
                to="/affiliate/commissions"
                className="text-xs font-medium text-primary hover:underline"
              >
                View commissions
              </Link>
            }
          >
            <CommissionChart data={series} />
          </ChartCard>
          <ChartCard
            title="Revenue Generated"
            description="Course sales made through your links"
            total={formatCurrency(t?.revenue ?? 0)}
            loading={q.loading}
          >
            <RevenueChart data={series} />
          </ChartCard>
        </div>

        <TableCard
          id="top-links"
          title="Top performing links"
          description={`Your referral links ranked by revenue · ${label}`}
          action={
            <div className="flex gap-2">
              <Button asChild size="sm" variant="ghost">
                <Link to="/affiliate/referral-links">View all links</Link>
              </Button>
              <Button size="sm" variant="outline" onClick={() => setLinkOpen(true)}>
                <Link2 className="size-4" />
                Create link
              </Button>
            </div>
          }
        >
          <TopLinksTable rows={d?.links.slice(0, 5)} loading={q.loading} />
        </TableCard>

        <TableCard
          id="recent-referrals"
          title="Recent referrals"
          description="Visitors and learners who came through your links."
          action={
            <Button asChild size="sm" variant="ghost">
              <Link to="/affiliate/referrals">View all referrals</Link>
            </Button>
          }
        >
          <ReferralsTable rows={d?.recentReferrals.slice(0, 6)} loading={q.loading} />
        </TableCard>
      </div>

      <ReferralLinkDrawer open={linkOpen} onOpenChange={setLinkOpen} editing={null} />
    </PageContainer>
  );
}
