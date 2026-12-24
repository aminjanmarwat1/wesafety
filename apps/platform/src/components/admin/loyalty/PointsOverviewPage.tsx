import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Award, Clock, Coins, Gift, ListChecks, SlidersHorizontal, Users } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useLoyaltyOptions, useLoyaltyOverview } from "@/hooks/useLoyalty";
import { formatCurrency, formatNumber } from "@/lib/format";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { formatDay } from "../students/studentMeta";
import { AdjustPointsDialog } from "./AdjustPointsDialog";
import { ActivityTypeBadge, MemberLink, PointsText, TierBadge } from "./LoyaltyBits";
import { SOURCE_LABEL } from "./loyaltyMeta";

const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const compact = (v: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export function PointsOverviewPage() {
  const q = useLoyaltyOverview();
  const can = useLoyaltyOptions().data?.can;
  const [adjusting, setAdjusting] = useState(false);
  const d = q.data;
  const k = d?.kpis;
  const maxSource = Math.max(1, ...(d?.sources.map((s) => s.points) ?? [1]));
  const maxTier = Math.max(1, ...(d?.tiers.map((t) => t.members) ?? [1]));

  return (
    <PageContainer>
      <PageHeader
        title="Loyalty points"
        description="How students earn and spend points across the TST loyalty programme."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/admin/loyalty/points/activity">
                <ListChecks className="size-4" />
                Points activity
              </Link>
            </Button>
            {can?.adjust ? (
              <Button size="sm" className="h-9" onClick={() => setAdjusting(true)}>
                <SlidersHorizontal className="size-4" />
                Adjust points
              </Button>
            ) : null}
          </div>
        }
      />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load the loyalty programme"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Points Issued"
              value={formatNumber(k?.issued ?? 0)}
              hint={`+${formatNumber(k?.issuedLast30 ?? 0)} in the last 30 days`}
              icon={<Coins className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Points Redeemed"
              value={formatNumber(k?.redeemed ?? 0)}
              hint={`${formatNumber(k?.redeemedLast30 ?? 0)} in the last 30 days`}
              icon={<Gift className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Active Members"
              value={formatNumber(k?.activeMembers ?? 0)}
              hint={`of ${formatNumber(k?.members ?? 0)} members · active in 90 days · ${formatNumber(k?.expired ?? 0)} pts expired`}
              icon={<Users className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending Redemptions"
              value={formatNumber(k?.pending.count ?? 0)}
              hint={`${formatNumber(k?.pending.points ?? 0)} points waiting for review`}
              icon={<Clock className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
          </div>

          {d && k && k.members === 0 ? (
            <div className="rounded-xl border border-border bg-card py-10 shadow-card">
              <EmptyState
                icon={<Award className="size-5" />}
                title="No members yet"
                description="Students join the programme automatically when they create an account."
              />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <DataCard
                  title="Points issued and redeemed"
                  description="Last 12 months"
                  className="min-w-0 xl:col-span-2"
                >
                  {d ? (
                    <ResponsiveContainer width="100%" height={250}>
                      <BarChart data={d.monthly} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
                        <CartesianGrid
                          vertical={false}
                          stroke="var(--color-border)"
                          strokeDasharray="3 3"
                        />
                        <XAxis
                          dataKey="label"
                          tickLine={false}
                          axisLine={false}
                          tick={axisStyle}
                          minTickGap={12}
                        />
                        <YAxis
                          tickLine={false}
                          axisLine={false}
                          tick={axisStyle}
                          width={44}
                          tickFormatter={compact}
                        />
                        <Tooltip
                          contentStyle={{
                            borderRadius: 10,
                            border: "1px solid var(--color-border)",
                            background: "var(--color-card)",
                            color: "var(--color-card-foreground)",
                            fontSize: 12,
                          }}
                          formatter={(v: number) => `${formatNumber(v)} pts`}
                        />
                        <Legend
                          wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                          iconType="circle"
                          iconSize={8}
                        />
                        <Bar
                          dataKey="issued"
                          name="Issued"
                          fill="var(--color-chart-3)"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={22}
                        />
                        <Bar
                          dataKey="redeemed"
                          name="Redeemed"
                          fill="var(--color-chart-1)"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={22}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <LoadingState rows={4} />
                  )}
                </DataCard>
                <DataCard title="Members by tier" description="Tier is based on lifetime points">
                  {d ? (
                    <ul className="space-y-3">
                      {d.tiers.map((t) => (
                        <li key={t.name}>
                          <div className="flex items-center justify-between gap-3 text-sm">
                            <span className="flex items-center gap-2">
                              <TierBadge tier={t.name} />
                              <span className="text-xs text-muted-foreground">
                                {t.at ? `${formatNumber(t.at)}+ pts` : "Starting tier"}
                              </span>
                            </span>
                            <span className="tabular font-semibold">{t.members}</span>
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${(t.members / maxTier) * 100}%` }}
                            />
                          </div>
                        </li>
                      ))}
                      <li className="border-t border-border pt-3 text-xs text-muted-foreground">
                        {formatNumber(k?.outstanding ?? 0)} points outstanding · worth{" "}
                        {formatCurrency(k?.outstanding ?? 0, { compact: true })}
                      </li>
                    </ul>
                  ) : (
                    <LoadingState rows={4} />
                  )}
                </DataCard>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <DataCard
                  title="Where points come from"
                  description="All-time points earned by rule"
                >
                  {d ? (
                    <ul className="space-y-3">
                      {d.sources.map((s) => (
                        <li key={s.source}>
                          <div className="flex items-center justify-between gap-3 text-sm">
                            <span>{SOURCE_LABEL[s.source]}</span>
                            <span className="tabular font-semibold">{formatNumber(s.points)}</span>
                          </div>
                          <div className="mt-1.5 h-1.5 rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-success"
                              style={{ width: `${(s.points / maxSource) * 100}%` }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <LoadingState rows={4} />
                  )}
                </DataCard>
                <DataCard title="Top members" description="Highest points balance" padded={false}>
                  {d ? (
                    <ul className="divide-y divide-border">
                      {d.topMembers.map((m, i) => (
                        <li key={m.id} className="flex items-center gap-3 px-5 py-2.5">
                          <span className="tabular w-4 text-xs text-muted-foreground">{i + 1}</span>
                          <span className="min-w-0 flex-1">
                            <MemberLink
                              id={m.id}
                              name={m.name}
                              className="block text-sm font-medium"
                            />
                            <span className="text-xs text-muted-foreground">
                              {formatNumber(m.lifetime)} lifetime
                            </span>
                          </span>
                          <TierBadge tier={m.tier} />
                          <span className="tabular w-20 text-right text-sm font-semibold">
                            {formatNumber(m.balance)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <LoadingState rows={5} />
                  )}
                </DataCard>
                <DataCard
                  title="Popular rewards"
                  description="Most redeemed"
                  padded={false}
                  actions={
                    <Button asChild variant="ghost" size="sm" className="h-8">
                      <Link to="/admin/loyalty/rewards">All rewards</Link>
                    </Button>
                  }
                >
                  {d ? (
                    <ul className="divide-y divide-border">
                      {d.popularRewards.map((r) => (
                        <li
                          key={r.id}
                          className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm"
                        >
                          <Link
                            to="/admin/loyalty/rewards/$id"
                            params={{ id: r.id }}
                            className="min-w-0 truncate outline-none hover:text-primary hover:underline focus-visible:underline"
                          >
                            {r.name}
                          </Link>
                          <span className="shrink-0 text-right">
                            <span className="tabular block font-semibold">{r.redemptions}×</span>
                            <span className="tabular block text-xs text-muted-foreground">
                              {formatNumber(r.points)} pts
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <LoadingState rows={5} />
                  )}
                </DataCard>
              </div>

              <DataCard
                title="Recent activity"
                padded={false}
                actions={
                  <Button asChild variant="ghost" size="sm" className="h-8">
                    <Link to="/admin/loyalty/points/activity">View all</Link>
                  </Button>
                }
              >
                {d ? (
                  <ul className="divide-y divide-border">
                    {d.recent.map((r) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 sm:flex-nowrap"
                      >
                        <span className="min-w-0 flex-1">
                          <MemberLink
                            id={r.user.id}
                            name={r.user.name}
                            className="block text-sm font-medium"
                          />
                          <span className="block truncate text-xs text-muted-foreground">
                            {r.activity}
                          </span>
                        </span>
                        <ActivityTypeBadge type={r.type} />
                        <span className="w-24 text-xs text-muted-foreground sm:text-right">
                          {formatDay(r.at)}
                        </span>
                        <PointsText points={r.points} className="w-24 text-right text-sm" />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <LoadingState rows={5} />
                )}
              </DataCard>
            </>
          )}
        </div>
      )}
      <AdjustPointsDialog open={adjusting} onClose={() => setAdjusting(false)} />
    </PageContainer>
  );
}
