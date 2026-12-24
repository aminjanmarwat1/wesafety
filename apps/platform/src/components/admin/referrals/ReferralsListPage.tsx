import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, Download, Gift, Hourglass, Loader2, RotateCcw, Search, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { referralsApi, type ApiReferral, type ApiReferralSource, type ApiReferralStatus, type ReferralListParams } from "@/api/referrals";
import { useAffiliatesList, useReferralsList } from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber } from "@/lib/format";
import { REFERRAL_STAGE, REFERRAL_STAGES } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import type { MockScenario } from "@/services/adminDashboardApi";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { ReferralsTable, type ReferralSort } from "./ReferralsTable";
import { DATE_PRESETS, REFERRAL_PAGE_SIZES } from "./referralMeta";
import { useReferralActions } from "./useReferralActions";

export type ReferralStatusFilter = ApiReferralStatus | "pending" | "learners" | "all";
export type ReferralDate = "all" | "30d" | "90d" | "12m";

export interface ReferralsPageState {
  search: string;
  status: ReferralStatusFilter;
  source: ApiReferralSource | "all";
  /** AFF-0001 */
  affiliate: string | "all";
  date: ReferralDate;
  sort: ReferralSort;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

const SEARCH_DEBOUNCE_MS = 300;
const TITLES: Partial<Record<ReferralStatusFilter, string>> = {
  pending: "Pending referrals",
  converted: "Converted referrals",
  rejected: "Rejected referrals",
  expired: "Expired referrals",
};

function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { id: T; label: string }[];
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as T)}>
      <SelectTrigger className={cn("h-9 text-xs", className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function dateFrom(date: ReferralDate) {
  if (date === "all") return undefined;
  const d = new Date();
  d.setDate(d.getDate() - (date === "30d" ? 29 : date === "90d" ? 89 : 364));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function toParams(state: Omit<ReferralsPageState, "page" | "pageSize">): ReferralListParams {
  return {
    search: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    source: state.source === "all" ? undefined : state.source,
    affiliate: state.affiliate === "all" ? undefined : state.affiliate,
    date_from: dateFrom(state.date),
    sort: state.sort,
    direction: state.dir,
  };
}

/** Affiliate referrals from MySQL (student-to-student referral rewards stay in the Loyalty module). */
export function ReferralsListPage({
  state,
  scenario,
  onChange,
  onReset,
}: {
  state: ReferralsPageState;
  scenario: MockScenario;
  onChange: (patch: Partial<ReferralsPageState>) => void;
  onReset: () => void;
}) {
  const params = toParams(state);
  const query = useReferralsList({ ...params, page: state.page, per_page: state.pageSize });
  const list = {
    ...query,
    error: query.error || scenario === "error",
    data: query.data && scenario === "empty" ? { ...query.data, items: [], pagination: { ...query.data.pagination, total: 0 } } : query.data,
  };
  const affiliates = useAffiliatesList({ per_page: 100, sort: "name", direction: "asc" }).data?.items ?? [];
  const actions = useReferralActions();
  const [exporting, setExporting] = useState(false);

  const [searchDraft, setSearchDraft] = useState(state.search);
  const pushedSearch = useRef(state.search);
  useEffect(() => {
    if (state.search !== pushedSearch.current) {
      pushedSearch.current = state.search;
      setSearchDraft(state.search);
    }
  }, [state.search]);
  useEffect(() => {
    if (searchDraft === pushedSearch.current) return;
    const timer = setTimeout(() => {
      pushedSearch.current = searchDraft;
      onChange({ search: searchDraft });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchDraft, onChange]);

  const data = list.data;
  const stats = data?.stats;
  const filtered = state.search !== "" || state.status !== "all" || state.source !== "all" || state.affiliate !== "all" || state.date !== "all";

  function toggleSort(key: ReferralSort) {
    onChange(state.sort === key ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" } : { sort: key, dir: key === "student" || key === "affiliate" ? "asc" : "desc" });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const rows: ApiReferral[] = [];
      for (let page = 1; page <= 50; page++) {
        const chunk = await referralsApi.list({ ...params, page, per_page: 100 });
        rows.push(...chunk.items);
        if (page >= chunk.pagination.totalPages) break;
      }
      downloadCsv(
        `referrals-${new Date().toISOString().slice(0, 10)}.csv`,
        ["Referral ID", "Affiliate", "Affiliate code", "Learner", "Learner ID", "Learner email", "Link", "Source", "Status", "Order", "Revenue (PKR)", "Commission (PKR)", "Clicked", "Registered", "Converted"],
        rows.map((r) => [
          r.id,
          r.affiliate.name,
          r.affiliate.code,
          r.customer?.name ?? "",
          r.customer?.id ?? "",
          r.customer?.email ?? "",
          r.link?.code ?? "",
          r.sourceLabel,
          REFERRAL_STAGE[r.status].label,
          r.order?.id ?? "",
          r.revenue,
          r.commission,
          r.clickedAt ? formatDay(r.clickedAt) : "",
          r.registeredAt ? formatDay(r.registeredAt) : "",
          r.convertedAt ? formatDay(r.convertedAt) : "",
        ]),
      );
      toast.success(`Exported ${rows.length} referrals.`);
    } catch {
      toast.error("Couldn't export referrals.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={TITLES[state.status] ?? "Referrals"}
        description="Visitors and learners referred by affiliates, from first click to paid order."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/admin/referrals/rewards">
                <Gift className="size-4" />
                Rewards
              </Link>
            </Button>
            <Button variant="outline" size="sm" className="h-9" onClick={() => void exportCsv()} disabled={exporting || !data?.pagination.total}>
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              Export
            </Button>
          </div>
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState title="We couldn't load referrals" description="Check your connection and try again." onRetry={list.refetch} />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Referrals"
              value={formatNumber(stats?.total ?? 0)}
              hint={`${formatNumber(stats?.clicked ?? 0)} clicked · ${formatNumber(stats?.expired ?? 0)} expired · ${formatNumber(stats?.rejected ?? 0)} rejected`}
              icon={<Share2 className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Pending"
              value={formatNumber((stats?.registered ?? 0) + (stats?.qualified ?? 0))}
              hint={`${formatNumber(stats?.qualified ?? 0)} with an unpaid order`}
              icon={<Hourglass className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Converted"
              value={formatNumber(stats?.converted ?? 0)}
              hint={`${(stats?.conversionRate ?? 0).toFixed(1)}% of referred learners`}
              icon={<BadgeCheck className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Attributed Revenue"
              value={formatCurrency(stats?.revenue ?? 0, { compact: true })}
              hint={`${formatCurrency(stats?.commission ?? 0, { compact: true })} commission earned`}
              icon={<Gift className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Search referral ID, affiliate, code, learner or link…"
                  aria-label="Search referrals"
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
              {filtered || searchDraft ? (
                <Button variant="ghost" size="sm" className="h-9 self-start text-muted-foreground lg:self-auto" onClick={onReset}>
                  <RotateCcw className="size-3.5" />
                  Reset
                </Button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <FilterSelect<ReferralStatusFilter>
                label="Status"
                value={state.status}
                onChange={(status) => onChange({ status })}
                options={[
                  { id: "all", label: "All stages" },
                  { id: "learners", label: "Learners only" },
                  { id: "pending", label: "Pending (not paid yet)" },
                  ...REFERRAL_STAGES.map((s) => ({ id: s, label: REFERRAL_STAGE[s].label })),
                ]}
              />
              <FilterSelect<string>
                label="Affiliate"
                value={state.affiliate}
                onChange={(affiliate) => onChange({ affiliate })}
                options={[{ id: "all", label: "All affiliates" }, ...affiliates.map((a) => ({ id: a.id, label: `${a.name} · ${a.code}` }))]}
              />
              <FilterSelect<ApiReferralSource | "all">
                label="Source"
                value={state.source}
                onChange={(source) => onChange({ source })}
                options={[
                  { id: "all", label: "All sources" },
                  { id: "link", label: "Referral link" },
                  { id: "code", label: "Referral code" },
                  { id: "manual", label: "Added by staff" },
                ]}
              />
              <FilterSelect<ReferralDate> label="Date" value={state.date} onChange={(date) => onChange({ date })} options={DATE_PRESETS} />
            </div>
          </div>

          <div className={cn("transition-opacity", list.refreshing && "opacity-60")} aria-busy={list.refreshing}>
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={8} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<Share2 className="size-5" />}
                  title={filtered ? "No referrals match your filters" : "No referrals yet"}
                  description={filtered ? "Try a different search or filter." : "Referrals appear when someone arrives through an affiliate's link or enters their code."}
                  action={filtered ? <Button variant="outline" size="sm" onClick={onReset}>Clear filters</Button> : undefined}
                />
              </div>
            ) : (
              <ReferralsTable rows={data.items} sort={state.sort} dir={state.dir} onSort={toggleSort} onAction={actions.run} />
            )}
          </div>

          {data && data.pagination.total > 0 ? (
            <AdminPagination
              label="Referrals pagination"
              page={data.pagination.page}
              pageCount={data.pagination.totalPages}
              pageSize={state.pageSize}
              pageSizes={REFERRAL_PAGE_SIZES}
              total={data.pagination.total}
              onPageChange={(page) => onChange({ page })}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}

      {actions.dialogs}
    </PageContainer>
  );
}
