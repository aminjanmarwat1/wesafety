import { useEffect, useState } from "react";
import { Percent, Search, SearchX, UserCheck, UserPlus, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { ApiReferralStatus } from "@/api/referrals";
import { rangeDates, rangeLabel, useLinks, useReferralsList } from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { REFERRAL_STAGE, visitorLabel } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import type { AffiliateRange } from "@/lib/affiliatePortal";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { AffiliateRangeFilter } from "../dashboard/AffiliateRangeFilter";
import { whenLabel } from "../dashboard/affiliateMeta";
import { ReferralDrawer } from "./ReferralDrawer";

export interface ReferralsPageState {
  range: AffiliateRange;
  status: "all" | ApiReferralStatus;
  /** Referral link code. */
  link: string | null;
  q: string;
  page: number;
  pageSize: number;
}

const TABS: { value: "all" | ApiReferralStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "clicked", label: "Clicked" },
  { value: "registered", label: "Registered" },
  { value: "qualified", label: "Qualified" },
  { value: "converted", label: "Converted" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
];
const ALL_LINKS = "__all";
const th =
  "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-3 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

/** The affiliate's own referrals (MySQL), from first click to paid order. */
export function ReferralsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: ReferralsPageState;
  selectedId: string | null;
  onChange: (patch: Partial<ReferralsPageState>) => void;
  onSelect: (id: string | null) => void;
}) {
  const dates = rangeDates(state.range);
  const q = useReferralsList({
    ...dates,
    status: state.status === "all" ? undefined : state.status,
    link: state.link ?? undefined,
    search: state.q || undefined,
    page: state.page,
    per_page: state.pageSize,
  });
  const links = useLinks({}).data?.items ?? [];
  const d = q.data;
  const label = rangeLabel(state.range);

  // Debounce typing into the URL.
  const [text, setText] = useState(state.q);
  const [synced, setSynced] = useState(state.q);
  if (state.q !== synced) {
    setSynced(state.q);
    setText(state.q);
  }
  useEffect(() => {
    if (text === state.q) return;
    const t = setTimeout(() => onChange({ q: text }), 300);
    return () => clearTimeout(t);
  }, [text, state.q, onChange]);

  const k = d?.stats;
  const pageCount = d?.pagination.totalPages ?? 1;
  const filtered = state.q !== "" || state.link !== null || state.status !== "all";
  const reset = () => {
    setText("");
    onChange({ q: "", link: null, status: "all" });
  };

  return (
    <PageContainer>
      <PageHeader
        title="Referrals"
        description="Track visitors and learners referred through your affiliate links."
        actions={
          <AffiliateRangeFilter value={state.range} onChange={(range) => onChange({ range })} />
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your referrals"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5" aria-busy={q.fetching}>
          <section
            aria-label="Referral summary"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Referrals"
              value={formatNumber(k?.total ?? 0)}
              hint={`${formatNumber(k?.clicked ?? 0)} still browsing · ${label}`}
              icon={<Users className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Registered Learners"
              value={formatNumber(k?.learners ?? 0)}
              hint={`${formatNumber(k?.qualified ?? 0)} with an unpaid order`}
              icon={<UserPlus className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Converted"
              value={formatNumber(k?.converted ?? 0)}
              hint={`${formatCurrency(k?.revenue ?? 0)} paid revenue`}
              icon={<UserCheck className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Conversion Rate"
              value={`${(k?.conversionRate ?? 0).toFixed(1)}%`}
              hint="of registered learners paid"
              icon={<Percent className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <section
            aria-labelledby="referrals-title"
            className="rounded-xl border border-border bg-card shadow-card"
          >
            <div className="flex flex-col gap-3 border-b border-border px-5 py-4 xl:flex-row xl:items-center xl:justify-between">
              <div>
                <h2 id="referrals-title" className="text-sm font-semibold">
                  Your referrals
                </h2>
                <p className="text-xs text-muted-foreground">
                  Everyone who came through your links · {label.toLowerCase()}
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search referrals"
                    placeholder="Learner, referral ID or link"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                <Select
                  value={state.link ?? ALL_LINKS}
                  onValueChange={(v) => v && onChange({ link: v === ALL_LINKS ? null : v })}
                >
                  <SelectTrigger className="h-9 sm:w-60" aria-label="Referral link">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_LINKS}>All links</SelectItem>
                    {links.map((l) => (
                      <SelectItem key={l.code} value={l.code}>
                        {l.name} · {l.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {filtered ? (
                  <Button variant="ghost" size="sm" className="h-9" onClick={reset}>
                    <X className="size-4" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Referral status"
              className="flex gap-1 overflow-x-auto border-b border-border px-3 scrollbar-slim"
            >
              {TABS.map((t) => {
                const active = state.status === t.value;
                const count = t.value === "all" ? k?.total : k?.[t.value];
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChange({ status: t.value })}
                    className={cn(
                      "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary text-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.label}
                    <span
                      className={cn(
                        "tabular rounded-full px-1.5 text-[11px]",
                        active ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {formatNumber(count ?? 0)}
                    </span>
                  </button>
                );
              })}
            </div>

            {q.loading ? (
              <div className="space-y-3 p-5" aria-busy="true">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : !d || d.items.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No referrals match" : "No referrals in this period"}
                  description={
                    filtered
                      ? "Try a different search, link or status."
                      : "Share your links — people who come through them appear here."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={reset}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1000px] text-sm">
                    <thead className="bg-surface/60">
                      <tr>
                        <th className={th}>Referral ID</th>
                        <th className={th}>Learner</th>
                        <th className={th}>Referral Link</th>
                        <th className={th}>Order</th>
                        <th className={thNum}>Revenue</th>
                        <th className={th}>Status</th>
                        <th className={thNum}>Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.items.map((r) => {
                        const s = REFERRAL_STAGE[r.status];
                        return (
                          <tr
                            key={r.id}
                            className={cn(
                              "cursor-pointer transition-colors hover:bg-surface/50",
                              selectedId === r.id && "bg-primary-soft/40",
                            )}
                            onClick={(e) => {
                              const target = e.target as HTMLElement;
                              if (!e.currentTarget.contains(target) || target.closest("button"))
                                return;
                              onSelect(r.id);
                            }}
                          >
                            <td className={td}>
                              <button
                                type="button"
                                onClick={() => onSelect(r.id)}
                                className="rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label={`Open referral ${r.id}`}
                              >
                                {r.id}
                              </button>
                            </td>
                            <td className={td}>
                              <span className="flex items-center gap-2">
                                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                                  {r.customer ? initials(r.customer.name) : "?"}
                                </span>
                                <span
                                  className={cn(
                                    "whitespace-nowrap font-medium",
                                    !r.customer && "text-muted-foreground",
                                  )}
                                >
                                  {r.customer?.name ?? visitorLabel}
                                </span>
                              </span>
                            </td>
                            <td className={cn(td, "max-w-[190px]")}>
                              <span className="block truncate">
                                {r.link?.name ?? r.sourceLabel}
                              </span>
                              <span className="block truncate font-mono text-[11px] text-muted-foreground">
                                {r.link?.code ?? ""}
                              </span>
                            </td>
                            <td className={cn(td, "whitespace-nowrap")}>
                              {r.order ? (
                                <>
                                  <span className="font-mono text-xs">{r.order.id}</span>
                                  {r.orderCount > 1 ? (
                                    <span className="block text-[11px] text-muted-foreground">
                                      {r.orderCount} orders
                                    </span>
                                  ) : null}
                                </>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className={tdNum}>{r.revenue ? formatCurrency(r.revenue) : "—"}</td>
                            <td className={td}>
                              <span title={r.reason ?? s.description}>
                                <ToneBadge tone={s.tone} label={s.label} />
                              </span>
                            </td>
                            <td
                              className={cn(
                                tdNum,
                                "whitespace-nowrap text-xs text-muted-foreground",
                              )}
                            >
                              {whenLabel(r.date)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Referrals pagination"
                    page={Math.min(state.page, pageCount)}
                    pageCount={pageCount}
                    pageSize={state.pageSize}
                    pageSizes={[20, 50, 100]}
                    total={d.pagination.total}
                    onPageChange={(page) => onChange({ page })}
                    onPageSizeChange={(pageSize) => onChange({ pageSize, page: 1 })}
                  />
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <ReferralDrawer id={selectedId} onClose={() => onSelect(null)} />
    </PageContainer>
  );
}
