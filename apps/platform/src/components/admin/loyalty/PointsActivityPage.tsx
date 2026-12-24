import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  ListChecks,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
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
import { allPages, loyaltyApi } from "@/api/loyalty";
import { useLoyaltyActivity, useLoyaltyOptions } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  ACTIVITY_SOURCES,
  ACTIVITY_TYPES,
  TIER_NAMES,
  type ActivityQuery,
  type ActivityRow,
} from "@/api/loyalty";
import { AdminPagination } from "../common/AdminPagination";
import { DateRangeFilter } from "../common/DateRangeFilter";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { AdjustPointsDialog } from "./AdjustPointsDialog";
import { ActivityTypeBadge, MemberLink, PointsText, TierBadge } from "./LoyaltyBits";
import { ACTIVITY_TYPE_META, LOYALTY_PAGE_SIZES, SOURCE_LABEL, dateTime } from "./loyaltyMeta";

export type ActivityPageState = ActivityQuery;

const SEARCH_DEBOUNCE_MS = 300;

function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger className="h-9 text-xs" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function RefCell({ row }: { row: ActivityRow }) {
  const { ref } = row;
  const cls =
    "font-mono text-[11px] text-muted-foreground outline-none hover:text-primary hover:underline focus-visible:underline";
  if (!ref.id) return null;
  if (ref.kind === "order")
    return (
      <Link to="/admin/orders/$id" params={{ id: ref.id }} className={cls}>
        {ref.label}
      </Link>
    );
  if (ref.kind === "redemption")
    return (
      <Link to="/admin/loyalty/redemptions" search={{ rdm: ref.id }} className={cls}>
        {ref.label}
      </Link>
    );
  if (ref.kind === "enrollment")
    return (
      <Link to="/admin/enrollments/$id" params={{ id: ref.id }} className={cls}>
        {ref.label}
      </Link>
    );
  return <span className="font-mono text-[11px] text-muted-foreground">{ref.label}</span>;
}

export function PointsActivityPage({
  state,
  onChange,
  onReset,
}: {
  state: ActivityPageState;
  onChange: (patch: Partial<ActivityPageState>) => void;
  onReset: () => void;
}) {
  const list = useLoyaltyActivity(state);
  const can = useLoyaltyOptions().data?.can;
  const [adjusting, setAdjusting] = useState(false);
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
  const filtered =
    state.search !== "" ||
    state.type !== "all" ||
    state.source !== "all" ||
    state.tier !== "all" ||
    state.date.preset !== "all";

  function sortBy(key: "date" | "points") {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: "desc" },
    );
  }
  const sortIcon = (k: "date" | "points") => {
    const Icon = state.sort !== k ? ArrowUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
    return <Icon className={cn("size-3.5", state.sort !== k && "opacity-50")} />;
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const rows = await allPages((page) => loyaltyApi.activity({ ...state, page, pageSize: 100 }));
      downloadCsv(
        `points-activity-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Date",
          "Member",
          "Member ID",
          "Tier",
          "Activity",
          "Points",
          "Type",
          "Source",
          "Balance after",
          "Reference",
        ],
        rows.map((r) => [
          dateTime(r.at),
          r.user.name,
          r.user.id,
          r.user.tier,
          r.activity,
          r.points,
          ACTIVITY_TYPE_META[r.type].label,
          SOURCE_LABEL[r.source],
          r.balanceAfter,
          r.ref.label,
        ]),
      );
      toast.success(`Exported ${rows.length} activity entries.`);
    } catch {
      toast.error("Couldn't export the activity.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Points activity"
        description="Every point earned, redeemed, adjusted or reversed, newest first."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => void exportCsv()}
              disabled={exporting || !data?.total}
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Export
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
      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load points activity"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Search member, activity or reference…"
                  aria-label="Search points activity"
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
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 self-start text-muted-foreground lg:self-auto"
                  onClick={onReset}
                >
                  <RotateCcw className="size-3.5" />
                  Reset
                </Button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <FilterSelect
                label="Type"
                value={state.type}
                onChange={(type) => onChange({ type })}
                options={[
                  { id: "all" as const, label: "All types" },
                  ...ACTIVITY_TYPES.map((t) => ({ id: t, label: ACTIVITY_TYPE_META[t].label })),
                ]}
              />
              <FilterSelect
                label="Source"
                value={state.source}
                onChange={(source) => onChange({ source })}
                options={[
                  { id: "all" as const, label: "All sources" },
                  ...ACTIVITY_SOURCES.map((s) => ({ id: s, label: SOURCE_LABEL[s] })),
                ]}
              />
              <FilterSelect
                label="Tier"
                value={state.tier}
                onChange={(tier) => onChange({ tier })}
                options={[
                  { id: "all" as const, label: "All tiers" },
                  ...TIER_NAMES.map((t) => ({ id: t, label: t })),
                ]}
              />
              <DateRangeFilter value={state.date} onChange={(date) => onChange({ date })} />
            </div>
          </div>

          {data ? (
            <div
              className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-surface/50 px-4 py-3 text-sm"
              aria-live="polite"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <ListChecks className="size-4 text-muted-foreground" />
                {formatNumber(data.total)} entries
              </span>
              <span>
                <span className="text-muted-foreground">Earned </span>
                <span className="tabular font-semibold text-success">
                  +{formatNumber(data.summary.earned)}
                </span>
              </span>
              <span>
                <span className="text-muted-foreground">Redeemed & removed </span>
                <span className="tabular font-semibold">
                  −{formatNumber(data.summary.redeemed)}
                </span>
              </span>
              <span>
                <span className="text-muted-foreground">Net </span>
                <span className="tabular font-semibold">
                  {data.summary.net >= 0 ? "+" : "−"}
                  {formatNumber(Math.abs(data.summary.net))} pts
                </span>
              </span>
            </div>
          ) : null}

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={10} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<ListChecks className="size-5" />}
                  title={filtered ? "No activity matches your filters" : "No points activity yet"}
                  description={
                    filtered
                      ? "Try a different search, filter or date range."
                      : "Points appear here as students buy and complete courses, join and redeem rewards."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
                <div className="relative overflow-x-auto scrollbar-slim">
                  <table className="w-full min-w-[860px] text-sm">
                    <thead>
                      <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                        <th scope="col" className="px-3 py-3 pl-5 text-left font-semibold">
                          User
                        </th>
                        <th scope="col" className="px-3 py-3 text-left font-semibold">
                          Activity
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-3 text-right font-semibold"
                          aria-sort={
                            state.sort === "points"
                              ? state.dir === "asc"
                                ? "ascending"
                                : "descending"
                              : undefined
                          }
                        >
                          <button
                            type="button"
                            onClick={() => sortBy("points")}
                            className={cn(
                              "inline-flex flex-row-reverse items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
                              state.sort === "points" && "text-foreground",
                            )}
                          >
                            Points
                            {sortIcon("points")}
                          </button>
                        </th>
                        <th scope="col" className="px-3 py-3 text-left font-semibold">
                          Type
                        </th>
                        <th
                          scope="col"
                          className="px-3 py-3 pr-5 text-left font-semibold"
                          aria-sort={
                            state.sort === "date"
                              ? state.dir === "asc"
                                ? "ascending"
                                : "descending"
                              : undefined
                          }
                        >
                          <button
                            type="button"
                            onClick={() => sortBy("date")}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
                              state.sort === "date" && "text-foreground",
                            )}
                          >
                            Date
                            {sortIcon("date")}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((r) => (
                        <tr
                          key={r.id}
                          className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                        >
                          <td className="py-3 pl-5 pr-3">
                            <div className="flex max-w-[200px] flex-col">
                              <MemberLink
                                id={r.user.id}
                                name={r.user.name}
                                className="font-medium"
                              />
                              <span className="mt-0.5 flex items-center gap-1.5">
                                <TierBadge tier={r.user.tier} />
                                <span className="truncate text-xs text-muted-foreground">
                                  {r.user.id}
                                </span>
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <p className="max-w-[340px] truncate" title={r.activity}>
                              {r.activity}
                            </p>
                            <p className="flex items-center gap-2 text-xs text-muted-foreground">
                              {SOURCE_LABEL[r.source]}
                              <RefCell row={r} />
                            </p>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <PointsText points={r.points} />
                            <p className="tabular text-[11px] text-muted-foreground">
                              Balance {formatNumber(r.balanceAfter)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <ActivityTypeBadge type={r.type} />
                          </td>
                          <td className="whitespace-nowrap py-3 pl-3 pr-5">
                            <p>{formatDay(r.at)}</p>
                            <p className="text-xs text-muted-foreground">{r.actor}</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {data && data.total > 0 ? (
            <AdminPagination
              label="Points activity pagination"
              page={data.page}
              pageCount={data.pageCount}
              pageSize={state.pageSize}
              pageSizes={LOYALTY_PAGE_SIZES}
              total={data.total}
              onPageChange={(page) => onChange({ page })}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}
      <AdjustPointsDialog open={adjusting} onClose={() => setAdjusting(false)} />
    </PageContainer>
  );
}
