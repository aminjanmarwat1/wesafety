import {
  BarChart3,
  Coins,
  Copy,
  Eye,
  MousePointerClick,
  Percent,
  ShoppingCart,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { referralUrl } from "@/api/affiliates";
import { rangeLabel, useLinkDetail } from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber } from "@/lib/format";
import { toChartSeries } from "@/lib/referralMeta";
import type { AffiliateRange } from "@/lib/affiliatePortal";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { ClicksConversionsChart, Legend } from "../dashboard/AffiliateCharts";
import { LINK_STATUS, copyLink } from "../dashboard/affiliateMeta";

function Metric({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string | undefined;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="text-primary">{icon}</span>
        {label}
      </p>
      <p className="tabular mt-1 text-lg font-semibold">{value}</p>
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** One link's real results (MySQL) for the selected range. */
export function LinkAnalyticsDrawer({
  linkCode,
  range,
  onClose,
}: {
  linkCode: string | null;
  range: AffiliateRange;
  onClose: () => void;
}) {
  const q = useLinkDetail(linkCode, range);
  const d = q.data;
  const s = d?.link.stats;
  const url = d ? referralUrl(d.link.path) : "";

  return (
    <Sheet open={Boolean(linkCode)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-xl">
        {q.notFound ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Link not found</SheetTitle>
            <EmptyState
              title="This link doesn't exist"
              description="Check the link and try again."
            />
          </div>
        ) : q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Link analytics</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading || !d || !s ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading link analytics</SheetTitle>
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
            <Skeleton className="h-60" />
          </div>
        ) : (
          <>
            <div className="border-b border-border px-6 py-5 pr-12">
              <div className="flex flex-wrap items-center gap-2">
                <SheetTitle>{d.link.name}</SheetTitle>
                <ToneBadge
                  tone={LINK_STATUS[d.link.status].tone}
                  label={d.link.status === "disabled" ? "Off" : LINK_STATUS[d.link.status].label}
                />
              </div>
              <SheetDescription>Link analytics · {rangeLabel(range)}</SheetDescription>
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-border bg-surface/60 p-2">
                <code className="min-w-0 flex-1 truncate px-1 text-xs">{url}</code>
                <Button size="sm" variant="outline" onClick={() => copyLink(url)}>
                  <Copy className="size-4" />
                  Copy Link
                </Button>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <section aria-label="Link metrics" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Metric
                  icon={<MousePointerClick className="size-3.5" />}
                  label="Clicks"
                  value={formatNumber(s.clicks)}
                />
                <Metric
                  icon={<Eye className="size-3.5" />}
                  label="Unique Visitors"
                  value={formatNumber(s.uniqueVisitors)}
                  hint={
                    s.clicks
                      ? `${Math.round((s.uniqueVisitors / s.clicks) * 100)}% of clicks`
                      : undefined
                  }
                />
                <Metric
                  icon={<UserPlus className="size-3.5" />}
                  label="Sign-ups"
                  value={formatNumber(s.referrals)}
                />
                <Metric
                  icon={<Users className="size-3.5" />}
                  label="Conversions"
                  value={formatNumber(s.conversions)}
                />
                <Metric
                  icon={<Percent className="size-3.5" />}
                  label="Conversion Rate"
                  value={`${(s.referrals ? (s.conversions / s.referrals) * 100 : 0).toFixed(1)}%`}
                  hint="of sign-ups paid"
                />
                <Metric
                  icon={<ShoppingCart className="size-3.5" />}
                  label="Orders"
                  value={formatNumber(s.orders)}
                />
                <Metric
                  icon={<TrendingUp className="size-3.5" />}
                  label="Revenue"
                  value={formatCurrency(s.revenue)}
                />
                <div className="col-span-1 sm:col-span-2">
                  <Metric
                    icon={<Coins className="size-3.5" />}
                    label="Commission"
                    value={formatCurrency(s.commission ?? 0)}
                    hint="Payable commission earned through this link"
                  />
                </div>
              </section>

              <section
                aria-label="Clicks vs Conversions"
                className="rounded-xl border border-border bg-card p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                    <BarChart3 className="size-4 text-primary" />
                    Clicks vs Conversions
                  </h3>
                  <Legend
                    items={[
                      { label: "Clicks", color: "var(--color-chart-1)" },
                      { label: "Conversions", color: "var(--color-chart-3)", line: true },
                    ]}
                  />
                </div>
                {s.clicks ? (
                  <ClicksConversionsChart data={toChartSeries(d.series)} />
                ) : (
                  <EmptyState
                    icon={<MousePointerClick className="size-5 text-muted-foreground" />}
                    title="No clicks in this period"
                    description={
                      d.link.status === "disabled"
                        ? "This link is turned off, so it isn't tracking visits."
                        : "Share your link — visits will show up here."
                    }
                  />
                )}
              </section>

              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Course</dt>
                  <dd className="font-medium">{d.link.course?.title ?? "No specific course"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Landing page</dt>
                  <dd className="font-medium">{d.link.landingLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Referral code</dt>
                  <dd className="font-mono font-medium">{d.link.code}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Created</dt>
                  <dd className="font-medium">
                    {new Date(d.link.createdAt).toLocaleDateString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </dd>
                </div>
              </dl>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
