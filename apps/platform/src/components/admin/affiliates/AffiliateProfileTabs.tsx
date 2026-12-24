import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  Coins,
  Hourglass,
  Image as ImageIcon,
  Link2,
  MousePointerClick,
  Plus,
  Power,
  Search,
  ShieldAlert,
  ShoppingCart,
  UserPlus,
  XCircle,
  CircleCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import {
  referralUrl,
  type AffiliateActivity,
  type AffiliateDetail,
  type AffiliatePeriod as Period,
} from "@/api/affiliates";
import type { ApiAffiliateLink } from "@/api/affiliate-links";
import type { ApiReferralStatus } from "@/api/referrals";
import {
  apiErrorMessage,
  useAffiliateMutations,
  useAffiliatesPerformance,
} from "@/hooks/useAffiliates";
import { useCommissionsList } from "@/hooks/useCommissions";
import { formatCurrency, formatNumber } from "@/lib/format";
import { COMMISSION_PENDING, REFERRAL_STAGE, visitorLabel } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { ReferralLinkDrawer } from "../../affiliate/links/ReferralLinkDrawer";
import { formatRelative } from "../activity/activityMeta";
import { AdminPagination } from "../common/AdminPagination";
import { formatDay } from "../students/studentMeta";
import { CopyButton, RateText, ToneBadge, TrendChip } from "./AffiliateBits";
import { PerformancePanel, PerformanceSkeleton } from "./AffiliatePerformance";
import { PeriodTabs, periodDates } from "./AffiliatePerformancePage";
import { change, periodLabel } from "./affiliateMeta";
import { partnerLink, type AffiliateAction } from "./useAffiliateActions";

const PAGE_SIZES = [10, 25, 50] as const;

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-foreground">{children || "—"}</dd>
    </div>
  );
}

function Th({
  children,
  right,
  className,
}: {
  children: ReactNode;
  right?: boolean;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap px-4 py-3 font-semibold first:pl-5 last:pr-5",
        right ? "text-right" : "text-left",
        className,
      )}
    >
      {children}
    </th>
  );
}

function TableShell({
  minWidth,
  head,
  children,
}: {
  minWidth: number;
  head: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative overflow-x-auto scrollbar-slim">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead>
          <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
            {head}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const td = "px-4 py-3 first:pl-5 last:pr-5";

function usePaged<T>(items: T[], resetKey: string) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
  const [key, setKey] = useState(resetKey);
  if (key !== resetKey) {
    setKey(resetKey);
    setPage(1);
  }
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pageCount);
  return {
    rows: items.slice((current - 1) * size, current * size),
    pagination:
      items.length > PAGE_SIZES[0] ? (
        <div className="border-t border-border px-5 py-3">
          <AdminPagination
            label="Table pagination"
            page={current}
            pageCount={pageCount}
            pageSize={size}
            pageSizes={PAGE_SIZES}
            total={items.length}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setSize(next);
              setPage(1);
            }}
          />
        </div>
      ) : null,
  };
}

// --- Overview ------------------------------------------------------------------------

export function OverviewTab({
  profile,
  onAction,
  onTab,
}: {
  profile: AffiliateDetail;
  onAction: (action: AffiliateAction) => void;
  onTab: (tab: "orders" | "links" | "referrals") => void;
}) {
  const { affiliate, metrics, can } = profile;
  const { last30, prev30 } = metrics;
  const stats = [
    { label: "Clicks", now: last30.clicks, before: prev30.clicks, money: false },
    { label: "Leads", now: last30.leads, before: prev30.leads, money: false },
    { label: "Sign-ups", now: last30.signups, before: prev30.signups, money: false },
    { label: "Conversions", now: last30.conversions, before: prev30.conversions, money: false },
    { label: "Revenue", now: last30.revenue, before: prev30.revenue, money: true },
  ];
  const paid = profile.orders.filter((o) => o.countsAsConversion);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="min-w-0 space-y-4 xl:col-span-2">
        {affiliate.status === "pending" ? (
          <section className="rounded-xl border border-warning/30 bg-warning-soft/60 p-5">
            <div className="flex items-start gap-3">
              <Hourglass className="mt-0.5 size-5 shrink-0 text-warning-foreground" />
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-foreground">
                  Application waiting for review
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Applied {formatDay(affiliate.joinedAt)} · {formatRelative(affiliate.joinedAt)}
                </p>
                {affiliate.pitch ? (
                  <blockquote className="mt-3 border-l-2 border-warning/50 pl-3 text-sm text-foreground">
                    “{affiliate.pitch}”
                  </blockquote>
                ) : null}
                {can.approve ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => onAction("approve")}>
                      <CircleCheck className="size-4" />
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="bg-card text-destructive hover:text-destructive"
                      onClick={() => onAction("reject")}
                    >
                      <XCircle className="size-4" />
                      Reject
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}
        {affiliate.status === "suspended" ||
        affiliate.status === "rejected" ||
        affiliate.status === "inactive" ? (
          <div
            role="status"
            className="flex items-start gap-3 rounded-xl border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm"
          >
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-destructive">
                {affiliate.status === "suspended"
                  ? "Suspended — links don't attribute new referrals."
                  : affiliate.status === "inactive"
                    ? "Deactivated — partner sign-in and links are disabled."
                    : "Application rejected."}
              </p>
              {affiliate.statusReason ? (
                <p className="mt-0.5 text-muted-foreground">Reason: {affiliate.statusReason}</p>
              ) : null}
            </div>
            {can.suspend &&
            (affiliate.status === "suspended" || affiliate.status === "inactive") ? (
              <Button
                size="sm"
                variant="outline"
                className="bg-card"
                onClick={() => onAction("reactivate")}
              >
                Reactivate
              </Button>
            ) : null}
          </div>
        ) : null}

        <DataCard title="Last 30 days" description="Compared with the 30 days before">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {stats.map((s) => (
              <div key={s.label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{s.label}</dt>
                <dd className="tabular mt-0.5 truncate text-lg font-semibold">
                  {s.money ? formatCurrency(s.now, { compact: true }) : formatNumber(s.now)}
                </dd>
                <dd className="mt-1">
                  <TrendChip value={change(s.now, s.before)} label="No earlier data" />
                </dd>
              </div>
            ))}
          </dl>
        </DataCard>

        <DataCard
          title="Recent conversions"
          description="Paid orders from this affiliate's referrals"
          padded={false}
          actions={
            paid.length > 5 ? (
              <Button size="sm" variant="ghost" onClick={() => onTab("orders")}>
                View all
              </Button>
            ) : undefined
          }
        >
          {paid.length === 0 ? (
            <EmptyState
              icon={<BadgeCheck className="size-5" />}
              title="No conversions yet"
              description="When a referred student pays an order, it shows up here."
            />
          ) : (
            <ul className="divide-y divide-border">
              {paid.slice(0, 5).map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{o.student.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {o.courseTitle ?? "—"} · {formatDay(o.placedAt)} ·{" "}
                      <span className="font-mono">{o.id}</span>
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="tabular block text-sm font-semibold">
                      {formatCurrency(o.netPaid)}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Commission pending
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DataCard>
      </div>

      <div className="min-w-0 space-y-4">
        <DataCard title="Details">
          <dl className="space-y-3">
            <Detail label="Email">{affiliate.email}</Detail>
            <Detail label="Phone">{affiliate.phone}</Detail>
            <Detail label="City">{affiliate.city}</Detail>
            <Detail label="Partner type">{affiliate.partnerTypeLabel}</Detail>
            {affiliate.contactPerson ? (
              <Detail label="Contact person">{affiliate.contactPerson}</Detail>
            ) : null}
            <Detail label="Website or channel">{affiliate.website}</Detail>
            <Detail label="Referral link">
              {affiliate.status === "active" ? (
                <span className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-xs">
                    {partnerLink(affiliate.code)}
                  </code>
                  <CopyButton
                    value={partnerLink(affiliate.code)}
                    label="Copy referral link"
                    iconOnly
                    variant="ghost"
                    toastText="Referral link copied."
                  />
                </span>
              ) : (
                <span className="text-muted-foreground">Works once the affiliate is active</span>
              )}
            </Detail>
            <Detail label="Commission">
              <span className="flex items-center justify-between gap-2">
                <span>
                  <RateText rate={affiliate.commissionRate} />
                  <span className="block text-[11px] font-normal text-muted-foreground">
                    Base rate · custom rules may override it
                  </span>
                </span>
                {can.edit && (affiliate.status === "active" || affiliate.status === "pending") ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() => onAction("rate")}
                  >
                    Change
                  </Button>
                ) : null}
              </span>
            </Detail>
            <Detail label="Payout method">
              {affiliate.payout ? (
                <span>
                  {affiliate.payout.methodLabel} ·{" "}
                  <span className="font-mono">{affiliate.payout.account}</span>
                  {affiliate.payout.bank ? (
                    <span className="block text-[11px] font-normal text-muted-foreground">
                      {affiliate.payout.bank}
                    </span>
                  ) : null}
                </span>
              ) : (
                <span className="text-muted-foreground">Not set up yet</span>
              )}
            </Detail>
            <Detail label="Applied">{formatDay(affiliate.joinedAt)}</Detail>
            <Detail label="Approved">
              {affiliate.approvedAt
                ? `${formatDay(affiliate.approvedAt)}${affiliate.approvedBy ? ` · ${affiliate.approvedBy}` : ""}`
                : "Not yet"}
            </Detail>
            {affiliate.notes ? <Detail label="Internal notes">{affiliate.notes}</Detail> : null}
          </dl>
        </DataCard>

        <DataCard title="At a glance" description="Lifetime, from MySQL">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Detail label="Referral links">{formatNumber(profile.links.length)}</Detail>
            <Detail label="Referrals">{formatNumber(metrics.lifetime.leads)}</Detail>
            <Detail label="Attributed orders">{formatNumber(metrics.lifetime.orders)}</Detail>
            <Detail label="Rank by revenue">{profile.rank ? `#${profile.rank}` : "—"}</Detail>
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => onTab("links")}>
              <Link2 className="size-4" />
              Links
            </Button>
            <Button size="sm" variant="outline" onClick={() => onTab("referrals")}>
              <UserPlus className="size-4" />
              Referrals
            </Button>
          </div>
        </DataCard>
      </div>
    </div>
  );
}

// --- Performance ---------------------------------------------------------------------

export function PerformanceTab({ id }: { id: string }) {
  const [period, setPeriod] = useState<Period>("90d");
  const report = useAffiliatesPerformance({ ...periodDates(period), affiliate: id });
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <PeriodTabs value={period} onChange={setPeriod} label="Performance period" />
      </div>
      {report.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={report.refetch} />
        </div>
      ) : report.loading || !report.data ? (
        <PerformanceSkeleton />
      ) : (
        <div className={cn("transition-opacity", report.refreshing && "opacity-60")}>
          <PerformancePanel report={report.data} periodText={periodLabel(period)} />
        </div>
      )}
    </div>
  );
}

// --- Links ---------------------------------------------------------------------------

export function LinksTab({ profile }: { profile: AffiliateDetail }) {
  const { setLinkActive } = useAffiliateMutations();
  const [drawer, setDrawer] = useState<{ open: boolean; editing: ApiAffiliateLink | null }>({
    open: false,
    editing: null,
  });
  const canManage = profile.can.manageLinks;
  const active = profile.affiliate.status === "active";

  async function toggle(link: ApiAffiliateLink) {
    try {
      await setLinkActive(link.code, link.status !== "active");
      toast.success(
        link.status === "active" ? `“${link.name}” turned off.` : `“${link.name}” turned on.`,
      );
    } catch (e) {
      toast.error(apiErrorMessage(e, "Couldn't change the link."));
    }
  }

  return (
    <DataCard
      title="Referral links"
      description="Lifetime clicks, sign-ups, conversions and revenue per link"
      padded={false}
      actions={
        canManage && active ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDrawer({ open: true, editing: null })}
          >
            <Plus className="size-4" />
            New link
          </Button>
        ) : undefined
      }
    >
      {profile.links.length === 0 ? (
        <EmptyState
          icon={<Link2 className="size-5" />}
          title="No referral links"
          description={
            active
              ? "A default link is created automatically."
              : "Links are created once the affiliate is active."
          }
        />
      ) : (
        <TableShell
          minWidth={900}
          head={
            <>
              <Th>Link</Th>
              <Th>Course</Th>
              <Th right>Clicks</Th>
              <Th right>Sign-ups</Th>
              <Th right>Conversions</Th>
              <Th right>Revenue</Th>
              <Th>Status</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </>
          }
        >
          {profile.links.map((l) => (
            <tr key={l.code} className="border-b border-border/70 last:border-0">
              <td className={td}>
                <p className="font-medium">{l.name}</p>
                <p className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                  {l.code}
                  <CopyButton
                    value={referralUrl(l.path)}
                    label={`Copy ${l.name} link`}
                    iconOnly
                    variant="ghost"
                    toastText="Referral link copied."
                    className="size-6"
                  />
                </p>
              </td>
              <td className={cn(td, "max-w-[200px] truncate text-muted-foreground")}>
                {l.course?.title ?? "—"}
              </td>
              <td className={cn(td, "tabular text-right")}>{formatNumber(l.stats.clicks)}</td>
              <td className={cn(td, "tabular text-right")}>{formatNumber(l.stats.referrals)}</td>
              <td className={cn(td, "tabular text-right")}>{formatNumber(l.stats.conversions)}</td>
              <td className={cn(td, "tabular text-right")}>
                {formatCurrency(l.stats.revenue, { compact: true })}
              </td>
              <td className={td}>
                <ToneBadge
                  tone={l.status === "active" ? "success" : "neutral"}
                  label={l.status === "active" ? (l.isDefault ? "Default" : "Active") : "Off"}
                />
              </td>
              <td className={cn(td, "text-right")}>
                {canManage && !l.isDefault ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() => void toggle(l)}
                    disabled={!active && l.status !== "active"}
                  >
                    <Power className="size-3.5" />
                    {l.status === "active" ? "Turn off" : "Turn on"}
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </TableShell>
      )}
      <ReferralLinkDrawer
        open={drawer.open}
        editing={drawer.editing}
        affiliateId={profile.affiliate.id}
        onOpenChange={(open) => setDrawer((s) => ({ ...s, open }))}
      />
    </DataCard>
  );
}

// --- Referrals -----------------------------------------------------------------------

const REFERRAL_FILTERS: { id: ApiReferralStatus | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "clicked", label: "Clicked" },
  { id: "registered", label: "Registered" },
  { id: "qualified", label: "Qualified" },
  { id: "converted", label: "Converted" },
  { id: "rejected", label: "Rejected" },
  { id: "expired", label: "Expired" },
];

export function ReferralsTab({ profile }: { profile: AffiliateDetail }) {
  const [filter, setFilter] = useState<ApiReferralStatus | "all">("all");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const map: Record<string, number> = { all: profile.referrals.length };
    for (const r of profile.referrals) map[r.status] = (map[r.status] ?? 0) + 1;
    return map;
  }, [profile.referrals]);
  const items = profile.referrals.filter(
    (r) =>
      (filter === "all" || r.status === filter) &&
      (!query.trim() ||
        [r.id, r.customer?.name ?? "", r.customer?.id ?? "", r.link?.code ?? ""].some((v) =>
          v.toLowerCase().includes(query.trim().toLowerCase()),
        )),
  );
  const { rows, pagination } = usePaged(items, `${filter}|${query}`);

  return (
    <DataCard
      title="Referrals"
      description="The latest 100 — open Referrals for the full list"
      padded={false}
      actions={
        <Button asChild size="sm" variant="ghost">
          <Link to="/admin/referrals" search={{ q: profile.affiliate.code }}>
            All referrals
          </Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-3 border-b border-border px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Referral stage" className="flex flex-wrap gap-1">
          {REFERRAL_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                filter === f.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-surface hover:text-foreground",
              )}
            >
              {f.label} <span className="tabular opacity-70">{counts[f.id] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="relative lg:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Learner, REF- or link code"
            aria-label="Search referrals"
            className="h-9 pl-9"
          />
        </div>
      </div>
      {items.length === 0 ? (
        <EmptyState
          title={profile.referrals.length ? "No referrals match" : "No referrals yet"}
          description={
            profile.referrals.length
              ? "Try another stage or search."
              : "Visitors and learners referred through this affiliate's links appear here."
          }
        />
      ) : (
        <>
          <TableShell
            minWidth={900}
            head={
              <>
                <Th>Referral</Th>
                <Th>Learner</Th>
                <Th>Link</Th>
                <Th>Order</Th>
                <Th right>Revenue</Th>
                <Th>Stage</Th>
                <Th>Date</Th>
              </>
            }
          >
            {rows.map((r) => {
              const s = REFERRAL_STAGE[r.status];
              return (
                <tr key={r.id} className="border-b border-border/70 last:border-0">
                  <td className={td}>
                    <Link
                      to="/admin/referrals/$id"
                      params={{ id: r.id }}
                      className="font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:underline"
                    >
                      {r.id}
                    </Link>
                  </td>
                  <td className={td}>
                    {r.customer ? (
                      <Link
                        to="/admin/students/$id"
                        params={{ id: r.customer.id }}
                        className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                      >
                        {r.customer.name}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">{visitorLabel}</span>
                    )}
                  </td>
                  <td className={cn(td, "font-mono text-xs text-muted-foreground")}>
                    {r.link?.code ?? r.sourceLabel}
                  </td>
                  <td className={cn(td, "font-mono text-xs")}>
                    {r.order ? (
                      <Link
                        to="/admin/orders/$id"
                        params={{ id: r.order.id }}
                        className="outline-none hover:text-primary hover:underline focus-visible:underline"
                      >
                        {r.order.id}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={cn(td, "tabular text-right")}>
                    {r.revenue ? formatCurrency(r.revenue, { compact: true }) : "—"}
                  </td>
                  <td className={td}>
                    <span title={r.reason ?? s.description}>
                      <ToneBadge tone={s.tone} label={s.label} />
                    </span>
                  </td>
                  <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                    {formatDay(r.date)}
                  </td>
                </tr>
              );
            })}
          </TableShell>
          {pagination}
        </>
      )}
    </DataCard>
  );
}

// --- Attributed orders ---------------------------------------------------------------

export function OrdersTab({ profile }: { profile: AffiliateDetail }) {
  const { rows, pagination } = usePaged(profile.orders, "orders");
  return (
    <DataCard
      title="Attributed orders"
      description="Orders placed by this affiliate's referred learners. Cancelled and refunded orders never count as conversions."
      padded={false}
    >
      {profile.orders.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart className="size-5" />}
          title="No attributed orders yet"
          description="Orders from referred learners appear here with their referral."
        />
      ) : (
        <>
          <TableShell
            minWidth={880}
            head={
              <>
                <Th>Order</Th>
                <Th>Learner</Th>
                <Th>Course</Th>
                <Th right>Total</Th>
                <Th right>Net paid</Th>
                <Th>Status</Th>
                <Th>Referral</Th>
                <Th>Placed</Th>
              </>
            }
          >
            {rows.map((o) => (
              <tr key={o.id} className="border-b border-border/70 last:border-0">
                <td className={td}>
                  <Link
                    to="/admin/orders/$id"
                    params={{ id: o.id }}
                    className="font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:underline"
                  >
                    {o.id}
                  </Link>
                </td>
                <td className={td}>{o.student.name}</td>
                <td className={cn(td, "max-w-[200px] truncate text-muted-foreground")}>
                  {o.courseTitle ?? "—"}
                  {o.itemCount > 1 ? ` +${o.itemCount - 1}` : ""}
                </td>
                <td className={cn(td, "tabular text-right")}>{formatCurrency(o.total)}</td>
                <td className={cn(td, "tabular text-right font-medium")}>
                  {formatCurrency(o.netPaid)}
                </td>
                <td className={td}>
                  <ToneBadge
                    tone={
                      o.countsAsConversion
                        ? "success"
                        : o.status === "pending"
                          ? "warning"
                          : "neutral"
                    }
                    label={
                      o.status === "confirmed"
                        ? "Paid"
                        : o.status.charAt(0).toUpperCase() + o.status.slice(1)
                    }
                  />
                </td>
                <td className={cn(td, "font-mono text-xs text-muted-foreground")}>
                  {o.referralId ? (
                    <Link
                      to="/admin/referrals/$id"
                      params={{ id: o.referralId }}
                      className="outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {o.referralId}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
                <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                  {formatDay(o.placedAt)}
                </td>
              </tr>
            ))}
          </TableShell>
          {pagination}
        </>
      )}
    </DataCard>
  );
}

// --- Commissions (real) ----------------------------------------------------------------

export function CommissionsTab({ profile }: { profile: AffiliateDetail }) {
  const allowed = profile.can.viewCommissions;
  const [page, setPage] = useState(1);
  const list = useCommissionsList({ affiliate: profile.affiliate.id, page, per_page: 10 }, allowed);
  if (!allowed) {
    return (
      <DataCard title="Commissions">
        <EmptyState
          icon={<Coins className="size-5" />}
          title="No access"
          description="You need the commissions.view permission to see this affiliate's commissions."
        />
      </DataCard>
    );
  }
  const s = list.data?.stats;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ["Pending", s?.pending],
            ["Available", s?.available],
            ["Paid", s?.paid],
            ["Reversed", s?.reversed],
          ] as const
        ).map(([label, b]) => (
          <div key={label} className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="tabular mt-1 text-lg font-semibold">{formatCurrency(b?.amount ?? 0)}</p>
            <p className="text-[11px] text-muted-foreground">
              {formatNumber(b?.count ?? 0)} commissions
            </p>
          </div>
        ))}
      </div>
      {profile.wallet ? (
        <div
          className="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3 shadow-card sm:flex-row sm:items-center sm:justify-between"
          aria-label="Wallet"
        >
          <p className="text-sm">
            <span className="font-medium">Wallet</span>{" "}
            <span className="font-mono text-xs text-muted-foreground">{profile.wallet.id}</span>
            <span className="text-muted-foreground"> · </span>
            <span className="tabular font-semibold">
              {formatCurrency(profile.wallet.available, {
                decimals: profile.wallet.available % 1 !== 0,
              })}
            </span>
            <span className="text-muted-foreground">
              {" "}
              available ·{" "}
              {formatCurrency(profile.wallet.pending, {
                decimals: profile.wallet.pending % 1 !== 0,
              })}{" "}
              pending ·{" "}
              {formatCurrency(profile.wallet.lifetimeReversed, {
                decimals: profile.wallet.lifetimeReversed % 1 !== 0,
              })}{" "}
              reversed
            </span>
            {profile.wallet.status !== "active" ? (
              <span className="text-warning-foreground"> · {profile.wallet.statusLabel}</span>
            ) : null}
          </p>
          <Button asChild size="sm" variant="ghost">
            <Link to="/admin/wallets/$id" params={{ id: profile.wallet.id }}>
              Open wallet
            </Link>
          </Button>
        </div>
      ) : null}
      <DataCard
        title="Commissions"
        description={`One per paid order item · this month ${formatCurrency(s?.thisMonth ?? 0)} · available commissions are credited to the wallet and paid out through Payouts`}
        actions={
          <Button asChild size="sm" variant="ghost">
            <Link to="/admin/commissions" search={{ affiliate: profile.affiliate.id }}>
              View all
            </Link>
          </Button>
        }
        padded={false}
      >
        {list.error ? (
          <ErrorState onRetry={list.refetch} />
        ) : !list.data ? (
          <p className="px-5 py-4 text-sm text-muted-foreground">Loading…</p>
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={<Coins className="size-5" />}
            title="No commissions yet"
            description="Commissions appear when a learner this affiliate referred pays for a course."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-5 py-2.5 text-left font-semibold">Commission</th>
                    <th className="px-3 py-2.5 text-left font-semibold">Order · course</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Basis</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Payable</th>
                    <th className="px-3 py-2.5 text-left font-semibold">Status</th>
                    <th className="px-3 py-2.5 text-left font-semibold">Earned</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((c) => (
                    <tr key={c.id} className="border-b border-border/70 last:border-0">
                      <td className="px-5 py-2.5">
                        <Link
                          to="/admin/commissions/$id"
                          params={{ id: c.id }}
                          className="font-mono text-xs font-semibold hover:text-primary hover:underline"
                        >
                          {c.id}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">{c.rateSummary}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-xs">{c.order.id}</span>
                        <p className="max-w-[220px] truncate text-xs text-muted-foreground">
                          {c.course?.title}
                        </p>
                      </td>
                      <td className="tabular px-3 py-2.5 text-right text-muted-foreground">
                        {formatCurrency(c.basis)}
                      </td>
                      <td
                        className={cn(
                          "tabular px-3 py-2.5 text-right font-semibold",
                          (c.status === "cancelled" || c.status === "reversed") &&
                            "text-muted-foreground line-through",
                        )}
                      >
                        {formatCurrency(
                          c.status === "cancelled" || c.status === "reversed"
                            ? c.amount
                            : c.payable,
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <ToneBadge tone={COMMISSION_TONE[c.status]} label={c.statusLabel} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                        {formatDay(c.earnedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.data.pagination.totalPages > 1 ? (
              <div className="border-t border-border px-5 py-3">
                <AdminPagination
                  label="Commissions pagination"
                  page={list.data.pagination.page}
                  pageCount={list.data.pagination.totalPages}
                  pageSize={10}
                  pageSizes={[10]}
                  total={list.data.pagination.total}
                  onPageChange={setPage}
                  onPageSizeChange={() => undefined}
                />
              </div>
            ) : null}
          </>
        )}
      </DataCard>
    </div>
  );
}

const COMMISSION_TONE = {
  pending: "warning",
  available: "info",
  paid: "success",
  cancelled: "danger",
  reversed: "neutral",
} as const;

// --- Marketing materials -------------------------------------------------------------

export function MaterialsTab({ profile }: { profile: AffiliateDetail }) {
  const active = profile.links.filter((l) => l.status === "active");
  return (
    <div className="space-y-4">
      <DataCard
        title="Tracking links"
        description="This affiliate's real links — share them with materials"
      >
        {active.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active links.</p>
        ) : (
          <ul className="space-y-2">
            {active.map((l) => (
              <li key={l.code} className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <span className="text-sm font-medium lg:w-56">{l.name}</span>
                <code className="flex min-w-0 flex-1 items-center truncate rounded-lg border border-border bg-surface px-3 py-2 text-sm">
                  {referralUrl(l.path)}
                </code>
                <CopyButton
                  value={referralUrl(l.path)}
                  label="Copy link"
                  toastText="Tracking link copied."
                  size="default"
                />
              </li>
            ))}
          </ul>
        )}
      </DataCard>
      <DataCard
        title="Marketing materials"
        description="Banners, posts and templates live in the materials library."
        actions={
          <Button asChild size="sm" variant="ghost">
            <Link to="/admin/affiliates/materials">Library</Link>
          </Button>
        }
      >
        <EmptyState
          icon={<ImageIcon className="size-5" />}
          title="Managed in the library"
          description="Open the library to download materials personalised with this affiliate's code."
        />
      </DataCard>
    </div>
  );
}

// --- Activity ------------------------------------------------------------------------

const ACTIVITY_ICONS: Record<AffiliateActivity["kind"], { icon: ReactNode; tone: string }> = {
  account: { icon: <UserPlus className="size-4" />, tone: "bg-primary-soft text-primary" },
  link: { icon: <Link2 className="size-4" />, tone: "bg-info-soft text-info" },
  referral: { icon: <MousePointerClick className="size-4" />, tone: "bg-info-soft text-info" },
  conversion: { icon: <BadgeCheck className="size-4" />, tone: "bg-success-soft text-success" },
  admin: {
    icon: <ShieldAlert className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
};

export function ActivityTab({ profile }: { profile: AffiliateDetail }) {
  return (
    <DataCard title="Activity" description="From the activity log · most recent first">
      {profile.activity.length === 0 ? (
        <EmptyState title="No activity yet" />
      ) : (
        <ol>
          {profile.activity.map((item, index) => {
            const { icon, tone } = ACTIVITY_ICONS[item.kind] ?? ACTIVITY_ICONS.admin;
            return (
              <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                {index < profile.activity.length - 1 ? (
                  <span
                    className="absolute bottom-0 left-4 top-9 w-px bg-border"
                    aria-hidden="true"
                  />
                ) : null}
                <span
                  className={cn(
                    "relative z-10 grid size-8 shrink-0 place-items-center rounded-full",
                    tone,
                  )}
                >
                  {icon}
                </span>
                <div className="min-w-0 pt-1">
                  <p className="text-sm text-foreground">{item.text}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDay(item.at)} · {formatRelative(item.at)} · {item.actor}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </DataCard>
  );
}
