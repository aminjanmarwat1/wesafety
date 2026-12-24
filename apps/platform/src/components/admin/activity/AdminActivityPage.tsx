import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  List,
  ListTree,
  RefreshCw,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { useAdminActivity } from "@/hooks/useAdminActivity";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ActivityQuery, AdminActivity } from "@/components/admin/activity/activityTypes";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { DashboardTabs } from "../dashboard/DashboardTabs";
import { ActivityDetailDrawer } from "./ActivityDetailDrawer";
import { ActivityFilterBar, type ActivityFilterValues } from "./ActivityFilterBar";
import { AdminPagination } from "../common/AdminPagination";
import { PAGE_SIZES } from "./activityMeta";
import { ActivityTable } from "./ActivityTable";
import { ActivityTimeline } from "./ActivityTimeline";

export type ActivityView = "timeline" | "table";

export interface ActivityPageState extends ActivityFilterValues {
  view: ActivityView;
  page: number;
  pageSize: number;
}

const SEARCH_DEBOUNCE_MS = 300;

function ViewSwitcher({
  view,
  onChange,
}: {
  view: ActivityView;
  onChange: (view: ActivityView) => void;
}) {
  const options = [
    { value: "timeline" as const, label: "Timeline", icon: ListTree },
    { value: "table" as const, label: "Table", icon: List },
  ];
  return (
    <div
      role="group"
      aria-label="View"
      className="inline-flex items-center rounded-lg border border-border bg-surface p-0.5"
    >
      {options.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            view === value
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}

export function AdminActivityPage({
  state,
  onChange,
  onReset,
}: {
  state: ActivityPageState;
  /** Any filter change other than paging resets to page 1 (handled by the route). */
  onChange: (patch: Partial<ActivityPageState>) => void;
  onReset: () => void;
}) {
  // Typing updates the box immediately; the URL (and the query) follow after a pause.
  const [searchDraft, setSearchDraft] = useState(state.search);
  const pushedSearch = useRef(state.search);
  useEffect(() => {
    // Only adopt the URL value when it changed from outside (reset, back button) —
    // not when it's echoing what we pushed, or it would clobber newer keystrokes.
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

  const query: ActivityQuery = {
    search: state.search,
    type: state.type,
    user: state.user,
    status: state.status,
    range: state.range,
    page: state.page,
    pageSize: state.pageSize,
  };
  const activity = useAdminActivity(query);
  const data = activity.data;

  const [selected, setSelected] = useState<AdminActivity | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  function openDetails(item: AdminActivity) {
    setSelected(item);
    setDrawerOpen(true);
  }

  const filtered =
    state.search !== "" || state.type !== "all" || state.user !== "all" || state.status !== "all";
  const canReset = filtered || state.range.preset !== "30d";
  const period = state.range.preset === "today" ? "today" : "in this period";

  return (
    <PageContainer>
      <DashboardTabs />
      <PageHeader
        title="Activity"
        description="Track student, course, sales and team activity across your operations."
        actions={
          <>
            <ViewSwitcher view={state.view} onChange={(view) => onChange({ view })} />
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              onClick={activity.refetch}
              disabled={activity.loading || activity.refreshing}
              aria-label="Refresh activity"
            >
              <RefreshCw className={cn("size-4", activity.refreshing && "animate-spin")} />
            </Button>
          </>
        }
      />

      {activity.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load activity"
            description="Check your connection and try again."
            onRetry={activity.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Activities"
              value={formatNumber(data?.stats.total ?? 0)}
              hint={`Recorded ${period}`}
              icon={<Activity className="size-4" />}
              loading={activity.loading}
              error={activity.error}
            />
            <AdminKpiCard
              label="Today"
              value={formatNumber(data?.stats.today ?? 0)}
              hint="Events since midnight"
              icon={<CalendarClock className="size-4" />}
              loading={activity.loading}
              error={activity.error}
            />
            <AdminKpiCard
              label="Important Events"
              value={formatNumber(data?.stats.important ?? 0)}
              hint="Need a closer look"
              icon={<Star className="size-4" />}
              loading={activity.loading}
              error={activity.error}
            />
            <AdminKpiCard
              label="Failed Events"
              value={formatNumber(data?.stats.failed ?? 0)}
              hint="Payments, emails and sign-ins"
              icon={<AlertTriangle className="size-4" />}
              loading={activity.loading}
              error={activity.error}
            />
          </div>

          <ActivityFilterBar
            values={{ ...state, search: searchDraft }}
            users={data?.users ?? []}
            onSearchChange={setSearchDraft}
            onChange={onChange}
            onReset={onReset}
            canReset={canReset || searchDraft !== ""}
          />

          <div className="flex items-center justify-between gap-3 text-sm">
            {activity.loading ? (
              <Skeleton className="h-4 w-32" />
            ) : (
              <p className="text-muted-foreground">
                <span className="font-medium text-foreground">
                  {formatNumber(data?.total ?? 0)}
                </span>{" "}
                {data?.total === 1 ? "activity" : "activities"}
                {filtered
                  ? data?.total === 1
                    ? " matches your filters"
                    : " match your filters"
                  : ""}
              </p>
            )}
          </div>

          <div
            className={cn("transition-opacity", activity.refreshing && "opacity-60")}
            aria-busy={activity.refreshing}
          >
            {activity.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={8} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<Activity className="size-5" />}
                  title={filtered ? "No activity matches your filters" : "No activity yet"}
                  description={
                    filtered
                      ? "Try a different search, or clear some filters."
                      : "Registrations, orders and team actions will appear here as they happen."
                  }
                  action={
                    canReset ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : state.view === "timeline" ? (
              <ActivityTimeline items={data.items} onSelect={openDetails} />
            ) : (
              <ActivityTable items={data.items} onSelect={openDetails} />
            )}
          </div>

          {data && data.total > 0 ? (
            <AdminPagination
              label="Activity pagination"
              pageSizes={PAGE_SIZES}
              page={data.page}
              pageCount={data.pageCount}
              pageSize={state.pageSize}
              total={data.total}
              onPageChange={(page) => {
                onChange({ page });
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}

      <ActivityDetailDrawer activity={selected} open={drawerOpen} onOpenChange={setDrawerOpen} />
    </PageContainer>
  );
}
