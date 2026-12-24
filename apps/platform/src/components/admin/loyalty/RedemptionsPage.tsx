import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Loader2,
  MoreHorizontal,
  PackageCheck,
  RotateCcw,
  Search,
  Ticket,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { useLoyaltyOptions, useRedemptions } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { REDEMPTION_STATUSES, type RedemptionQuery, type RedemptionStatus } from "@/api/loyalty";
import { AdminPagination } from "../common/AdminPagination";
import { DateRangeFilter } from "../common/DateRangeFilter";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { MemberLink, RedemptionStatusBadge, RewardIcon, TierBadge } from "./LoyaltyBits";
import { RedemptionDrawer } from "./RedemptionDrawer";
import { LOYALTY_PAGE_SIZES, REDEMPTION_STATUS_META, dateTime, pts } from "./loyaltyMeta";
import { useRedemptionActions } from "./useRedemptionActions";

export type RedemptionsPageState = RedemptionQuery;

const TITLES: Partial<Record<RedemptionStatus, string>> = {
  pending: "Pending redemptions",
  completed: "Completed redemptions",
  approved: "Approved redemptions",
  rejected: "Rejected redemptions",
};

export function RedemptionsPage({
  state,
  selectedId,
  onChange,
  onReset,
  onSelect,
}: {
  state: RedemptionsPageState;
  selectedId: string | null;
  onChange: (patch: Partial<RedemptionsPageState>) => void;
  onReset: () => void;
  onSelect: (id: string | null) => void;
}) {
  const list = useRedemptions(state);
  const canAct = useLoyaltyOptions().data?.can.redemptions ?? false;
  const actions = useRedemptionActions();
  const [exporting, setExporting] = useState(false);
  const [searchDraft, setSearchDraft] = useState(state.search);
  const pushed = useRef(state.search);
  useEffect(() => {
    if (state.search !== pushed.current) {
      pushed.current = state.search;
      setSearchDraft(state.search);
    }
  }, [state.search]);
  useEffect(() => {
    if (searchDraft === pushed.current) return;
    const t = setTimeout(() => {
      pushed.current = searchDraft;
      onChange({ search: searchDraft });
    }, 300);
    return () => clearTimeout(t);
  }, [searchDraft, onChange]);

  const data = list.data;
  const stats = data?.stats;
  const filtered =
    state.search !== "" ||
    state.rewardId !== "all" ||
    state.fulfilment !== "all" ||
    state.date.preset !== "all";

  function sortBy(key: "date" | "points") {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: "desc" },
    );
  }
  const sortHeader = (label: string, key: "date" | "points", right = false, extra = "") => {
    const active = state.sort === key;
    const Icon = !active ? ArrowUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        aria-sort={active ? (state.dir === "asc" ? "ascending" : "descending") : undefined}
        className={cn(
          "whitespace-nowrap px-3 py-3 font-semibold",
          right ? "text-right" : "text-left",
          extra,
        )}
      >
        <button
          type="button"
          onClick={() => sortBy(key)}
          className={cn(
            "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
            right && "flex-row-reverse",
            active && "text-foreground",
          )}
        >
          {label}
          <Icon className={cn("size-3.5", !active && "opacity-50")} />
        </button>
      </th>
    );
  };

  async function exportCsv() {
    setExporting(true);
    try {
      const rows = await allPages((page) =>
        loyaltyApi.redemptions({ ...state, page, pageSize: 100 }),
      );
      downloadCsv(
        `redemptions-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Redemption ID",
          "Member",
          "Member ID",
          "Tier",
          "Reward",
          "Reward ID",
          "Points",
          "Status",
          "Requested",
          "Completed",
          "Code",
        ],
        rows.map((r) => [
          r.id,
          r.user.name,
          r.user.id,
          r.user.tier,
          r.reward.name,
          r.reward.id,
          r.points,
          REDEMPTION_STATUS_META[r.status].label,
          dateTime(r.requestedAt),
          r.completedAt ? dateTime(r.completedAt) : "",
          r.code ?? "",
        ]),
      );
      toast.success(`Exported ${rows.length} redemptions.`);
    } catch {
      toast.error("Couldn't export redemptions.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={(state.status !== "all" && TITLES[state.status]) || "Redemptions"}
        description="Rewards members have claimed with their points."
        actions={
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
        }
      />
      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load redemptions"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Pending"
              value={formatNumber(stats?.pending.count ?? 0)}
              hint={`${formatNumber(stats?.pending.points ?? 0)} points on hold`}
              icon={<Clock className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="To Deliver"
              value={formatNumber(stats?.approved ?? 0)}
              hint="Approved, not yet delivered"
              icon={<Truck className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Completed (30 days)"
              value={formatNumber(stats?.completed30.count ?? 0)}
              hint={`${formatNumber(stats?.completed30.points ?? 0)} points redeemed`}
              icon={<CheckCircle2 className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Rejected (30 days)"
              value={formatNumber(stats?.rejected30 ?? 0)}
              hint="Points returned to members"
              icon={<XCircle className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <div
            role="tablist"
            aria-label="Redemption status"
            className="relative flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
          >
            {(["all", ...REDEMPTION_STATUSES] as const).map((s) => {
              const active = state.status === s;
              const count = s === "all" ? undefined : data?.counts[s];
              return (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChange({ status: s })}
                  className={cn(
                    "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s === "all" ? "All" : REDEMPTION_STATUS_META[s].label}
                  {count !== undefined ? (
                    <span
                      className={cn(
                        "tabular rounded-full px-1.5 text-[11px]",
                        active ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search redemption ID, member, reward or code…"
                aria-label="Search redemptions"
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
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:w-[560px]">
              <Select value={state.rewardId} onValueChange={(rewardId) => onChange({ rewardId })}>
                <SelectTrigger className="h-9 text-xs" aria-label="Reward">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value="all">All rewards</SelectItem>
                  {(data?.rewards ?? []).map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={state.fulfilment}
                onValueChange={(v) => onChange({ fulfilment: v as RedemptionQuery["fulfilment"] })}
              >
                <SelectTrigger className="h-9 text-xs" aria-label="Delivery">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Digital & delivered</SelectItem>
                  <SelectItem value="digital">Digital only</SelectItem>
                  <SelectItem value="physical">Delivered only</SelectItem>
                </SelectContent>
              </Select>
              <DateRangeFilter value={state.date} onChange={(date) => onChange({ date })} />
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

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={8} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<Ticket className="size-5" />}
                  title={
                    filtered
                      ? "No redemptions match your filters"
                      : state.status !== "all"
                        ? `No ${REDEMPTION_STATUS_META[state.status].label.toLowerCase()} redemptions`
                        : "No redemptions yet"
                  }
                  description={
                    filtered
                      ? "Try a different search or filter."
                      : "Members' reward requests appear here."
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
                  <table className="w-full min-w-[900px] text-sm">
                    <thead>
                      <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                        <th scope="col" className="px-3 py-3 pl-5 text-left font-semibold">
                          User
                        </th>
                        <th scope="col" className="px-3 py-3 text-left font-semibold">
                          Reward
                        </th>
                        {sortHeader("Points", "points", true)}
                        <th scope="col" className="px-3 py-3 text-left font-semibold">
                          Status
                        </th>
                        {sortHeader("Date", "date")}
                        <th scope="col" className="w-12 px-3 py-3 pr-5">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((r) => (
                        <tr
                          key={r.id}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest("a,button,[role=menuitem]"))
                              return;
                            onSelect(r.id);
                          }}
                          className={cn(
                            "cursor-pointer border-b border-border/70 last:border-0 hover:bg-surface/70",
                            selectedId === r.id && "bg-primary-soft/40",
                          )}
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
                            <div className="flex items-center gap-3">
                              <RewardIcon category={r.reward.category} />
                              <div className="min-w-0">
                                <p className="max-w-[260px] truncate font-medium">
                                  {r.reward.name}
                                </p>
                                <button
                                  type="button"
                                  onClick={() => onSelect(r.id)}
                                  className="rounded-sm font-mono text-xs text-muted-foreground outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                                  aria-label={`View redemption ${r.id}`}
                                >
                                  {r.id}
                                </button>
                                <span className="text-xs text-muted-foreground">
                                  {" "}
                                  · {r.reward.fulfilment === "physical" ? "Delivered" : "Digital"}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-3 text-right font-semibold">
                            <span
                              className={cn(
                                (r.status === "rejected" || r.status === "cancelled") &&
                                  "text-muted-foreground line-through",
                              )}
                            >
                              {pts(r.points)}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <RedemptionStatusBadge status={r.status} />
                            {r.code ? (
                              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                {r.code}
                              </p>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <p>{formatDay(r.requestedAt)}</p>
                            <p className="text-xs text-muted-foreground">
                              {r.completedAt
                                ? `Done ${formatDay(r.completedAt)}`
                                : new Date(r.requestedAt).toLocaleTimeString("en-GB", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                            </p>
                          </td>
                          <td className="px-3 py-3 pr-5 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8"
                                  aria-label={`Actions for ${r.id}`}
                                >
                                  <MoreHorizontal className="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                <DropdownMenuItem onSelect={() => onSelect(r.id)}>
                                  <Eye className="size-4" />
                                  View details
                                </DropdownMenuItem>
                                {canAct && r.status === "pending" ? (
                                  <DropdownMenuItem onSelect={() => actions.run("approve", r)}>
                                    <BadgeCheck className="size-4" />
                                    {r.reward.fulfilment === "physical"
                                      ? "Approve"
                                      : "Approve & issue"}
                                  </DropdownMenuItem>
                                ) : null}
                                {canAct && r.status === "approved" ? (
                                  <DropdownMenuItem onSelect={() => actions.run("complete", r)}>
                                    <PackageCheck className="size-4" />
                                    Mark delivered
                                  </DropdownMenuItem>
                                ) : null}
                                {canAct && (r.status === "pending" || r.status === "approved") ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onSelect={() => actions.run("reject", r)}
                                      className="text-destructive focus:text-destructive"
                                    >
                                      <XCircle className="size-4" />
                                      Reject
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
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
              label="Redemptions pagination"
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
      <RedemptionDrawer id={selectedId} onClose={() => onSelect(null)} onAction={actions.run} />
      {actions.dialogs}
    </PageContainer>
  );
}
