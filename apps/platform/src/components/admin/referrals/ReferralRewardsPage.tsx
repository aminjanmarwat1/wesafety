import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  CircleDollarSign,
  Clock,
  Gift,
  Handshake,
  Search,
  Send,
  Undo2,
  UserX,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { RewardStatusFilter } from "@/api/referrals";
import { useReferralRewards } from "@/hooks/useAdminReferrals";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { formatDay } from "../students/studentMeta";
import { REFERRAL_PAGE_SIZES, REWARD_STATUS_FILTERS, REWARD_STATUS_META } from "./referralMeta";

interface RewardsQuery {
  search: string;
  status: RewardStatusFilter | "all";
  page: number;
  pageSize: number;
}

const linkClass = "outline-none hover:text-primary hover:underline focus-visible:underline";

type Portal = "admin" | "sa";

/** Admin links to the record's page; the Super Admin portal has no such pages, so plain text. */
function RecordLink({
  portal,
  to,
  id,
  className,
  children,
}: {
  portal: Portal;
  to: "/admin/referrals/$id" | "/admin/affiliates/$id" | "/admin/commissions/$id";
  id: string;
  className?: string;
  children: ReactNode;
}) {
  return portal === "admin" ? (
    <Link to={to} params={{ id }} className={cn(className, linkClass)}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

/**
 * Referral rewards: the commissions affiliates earned through referrals (real commission records).
 * Learners don't earn referral rewards — referrals are affiliate attribution only.
 */
export function ReferralRewardsPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Referral rewards"
        description="Commission affiliates earned through their referrals."
      />
      <ReferralRewardsView portal="admin" />
    </PageContainer>
  );
}

/** The rewards KPIs, list, policy and top referrers — Admin page and the Super Admin tab. */
export function ReferralRewardsView({ portal }: { portal: Portal }) {
  const [query, setQuery] = useState<RewardsQuery>({
    search: "",
    status: "all",
    page: 1,
    pageSize: REFERRAL_PAGE_SIZES[0],
  });
  const [searchDraft, setSearchDraft] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setQuery((q) => (q.search === searchDraft ? q : { ...q, search: searchDraft, page: 1 })),
      300,
    );
    return () => clearTimeout(timer);
  }, [searchDraft]);
  const result = useReferralRewards({
    search: query.search,
    status: query.status === "all" ? undefined : query.status,
    page: query.page,
    per_page: query.pageSize,
  });
  const data = result.data;
  const stats = data?.stats;
  const policy = data?.policy;
  const filtered = query.search !== "" || query.status !== "all";

  return (
    <>
      {result.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load rewards"
            description="Check your connection and try again."
            onRetry={result.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Commission generated"
              value={formatCurrency(stats?.generated ?? 0, { compact: true })}
              hint={`${formatNumber(stats?.count ?? 0)} commissions · ${formatNumber(stats?.referrals ?? 0)} referrals`}
              icon={<CircleDollarSign className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
            <AdminKpiCard
              label="Awaiting payout"
              value={formatCurrency(stats?.awaiting ?? 0, { compact: true })}
              hint="Pending or available"
              icon={<Clock className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
            <AdminKpiCard
              label="Paid out"
              value={formatCurrency(stats?.paid ?? 0, { compact: true })}
              hint="Through affiliate payouts"
              icon={<Send className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
            <AdminKpiCard
              label="Reversed"
              value={formatCurrency(stats?.reversed ?? 0, { compact: true })}
              hint={`${formatNumber(stats?.reversedCount ?? 0)} cancelled or reversed`}
              icon={<Undo2 className="size-4" />}
              loading={result.loading}
              error={result.error}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="min-w-0 space-y-4 xl:col-span-2">
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card lg:flex-row lg:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder="Search referral, commission, affiliate, learner, course or order…"
                    aria-label="Search rewards"
                    className="h-9 bg-surface pl-9 pr-9"
                  />
                  {searchDraft ? (
                    <button
                      type="button"
                      onClick={() => setSearchDraft("")}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <X className="size-4" />
                    </button>
                  ) : null}
                </div>
                <Select
                  value={query.status}
                  onValueChange={(status) =>
                    setQuery((q) => ({ ...q, status: status as RewardsQuery["status"], page: 1 }))
                  }
                >
                  <SelectTrigger className="h-9 text-xs lg:w-[170px]" aria-label="Reward status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REWARD_STATUS_FILTERS.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div
                className={cn(
                  "overflow-hidden rounded-xl border border-border bg-card shadow-card transition-opacity",
                  result.refreshing && "opacity-60",
                )}
              >
                {result.loading ? (
                  <LoadingState rows={8} />
                ) : !data || data.items.length === 0 ? (
                  <EmptyState
                    icon={<Gift className="size-5" />}
                    title={filtered ? "No rewards match your filters" : "No rewards yet"}
                    description={
                      filtered
                        ? "Try a different search or filter."
                        : "Commission is recorded when a referred learner's order is paid."
                    }
                  />
                ) : (
                  <div className="relative overflow-x-auto scrollbar-slim">
                    <table className="w-full min-w-[720px] text-sm">
                      <thead>
                        <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                          <th scope="col" className="px-5 py-3 text-left font-semibold">
                            Referral
                          </th>
                          <th scope="col" className="px-3 py-3 text-left font-semibold">
                            Earned by
                          </th>
                          <th scope="col" className="px-3 py-3 text-left font-semibold">
                            For
                          </th>
                          <th scope="col" className="px-3 py-3 text-right font-semibold">
                            Commission
                          </th>
                          <th scope="col" className="px-5 py-3 text-left font-semibold">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((row) => {
                          const voided = row.status === "reversed" || row.status === "cancelled";
                          return (
                            <tr key={row.id} className="border-b border-border/70 last:border-0">
                              <td className="px-5 py-3">
                                <RecordLink
                                  portal={portal}
                                  to="/admin/referrals/$id"
                                  id={row.referral.id}
                                  className="whitespace-nowrap font-mono text-xs font-semibold"
                                >
                                  {row.referral.id}
                                </RecordLink>
                                <p className="whitespace-nowrap text-xs text-muted-foreground">
                                  {row.earnedAt ? formatDay(row.earnedAt) : "—"}
                                </p>
                              </td>
                              <td className="px-3 py-3">
                                <div className="max-w-[170px]">
                                  <RecordLink
                                    portal={portal}
                                    to="/admin/affiliates/$id"
                                    id={row.affiliate.id}
                                    className="block truncate font-medium"
                                  >
                                    {row.affiliate.name}
                                  </RecordLink>
                                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                                    {row.affiliate.code}
                                  </p>
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <div className="max-w-[200px]">
                                  <p className="truncate">{row.customer?.name ?? "—"}</p>
                                  <p className="truncate text-xs text-muted-foreground">
                                    {row.courseTitle ?? "—"} · {row.order}
                                  </p>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right">
                                <RecordLink
                                  portal={portal}
                                  to="/admin/commissions/$id"
                                  id={row.id}
                                  className={cn(
                                    "tabular font-semibold",
                                    voided && "text-muted-foreground line-through",
                                  )}
                                >
                                  {formatCurrency(row.amount)}
                                </RecordLink>
                                <p className="text-[11px] text-muted-foreground">
                                  {!voided && row.reversedAmount > 0
                                    ? `${formatCurrency(row.reversedAmount)} reversed`
                                    : row.id}
                                </p>
                              </td>
                              <td className="px-5 py-3">
                                <ToneBadge {...REWARD_STATUS_META[row.status]} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {data && data.pagination.total > 0 ? (
                <AdminPagination
                  label="Rewards pagination"
                  page={data.pagination.page}
                  pageCount={data.pagination.totalPages}
                  pageSize={query.pageSize}
                  pageSizes={REFERRAL_PAGE_SIZES}
                  total={data.pagination.total}
                  onPageChange={(page) => setQuery((q) => ({ ...q, page }))}
                  onPageSizeChange={(pageSize) => setQuery((q) => ({ ...q, pageSize, page: 1 }))}
                />
              ) : null}
            </div>

            <div className="min-w-0 space-y-4">
              <DataCard title="How rewards work">
                <ul className="space-y-4 text-sm">
                  <li className="flex gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                      <Handshake className="size-4" />
                    </span>
                    <span>
                      <span className="block font-medium">Affiliates earn commission</span>
                      <span className="block text-xs text-muted-foreground">
                        On every paid order from a learner they referred, at the rule, course or
                        affiliate rate. It stays pending for {policy?.validationDays ?? "—"} days,
                        then affiliates can request a payout (from{" "}
                        {policy ? formatCurrency(policy.minPayout) : "—"}).{" "}
                        {portal === "admin" ? (
                          <Link
                            to="/admin/affiliates/commission-rules"
                            className="text-primary outline-none hover:underline focus-visible:underline"
                          >
                            Commission rules
                          </Link>
                        ) : null}
                      </span>
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                      <Clock className="size-4" />
                    </span>
                    <span>
                      <span className="block font-medium">
                        {policy?.attributionDays ?? "—"}-day attribution
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        A visitor has {policy?.attributionDays ?? "—"} days from the click to sign
                        up; their orders count for the affiliate for{" "}
                        {policy?.attributionDays ?? "—"} days after sign-up. Refunds, cancellations
                        and rejected referrals reverse or cancel the commission.
                      </span>
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                      <UserX className="size-4" />
                    </span>
                    <span>
                      <span className="block font-medium">No learner referral rewards</span>
                      <span className="block text-xs text-muted-foreground">
                        Learners don't have referral codes and don't earn points for referrals.
                      </span>
                    </span>
                  </li>
                </ul>
              </DataCard>

              <DataCard title="Top referrers" description="By converted referrals" padded={false}>
                {!data || data.topReferrers.length === 0 ? (
                  <EmptyState title="No converted referrals yet" />
                ) : (
                  <ol className="divide-y divide-border">
                    {data.topReferrers.map((r, i) => (
                      <li key={r.affiliate.id} className="flex items-center gap-3 px-5 py-2.5">
                        <span className="tabular w-4 text-xs font-semibold text-muted-foreground">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <RecordLink
                            portal={portal}
                            to="/admin/affiliates/$id"
                            id={r.affiliate.id}
                            className="block truncate text-sm font-medium"
                          >
                            {r.affiliate.name}
                          </RecordLink>
                          <span className="text-xs text-muted-foreground">
                            {formatNumber(r.converted)} of {formatNumber(r.learners)} learners
                            converted
                          </span>
                        </span>
                        <span className="tabular text-right text-sm font-semibold">
                          {formatCurrency(r.commission, { compact: true })}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </DataCard>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
