import { useEffect, useState, useMemo } from "react";
import { formatRelative } from "@/components/admin/activity/activityMeta";
import { useQuickActionPrefs } from "@/hooks/useQuickActionPrefs";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CalendarRange,
  Coins,
  Command,
  Download,
  Filter,
  Sparkles,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataCard, StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay, TransactionRow } from "@/components/common/financial";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import {
  ChannelMixChart,
  CommissionBarChart,
  RevenueAreaChart,
} from "@/components/dashboard/RevenueCharts";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import { useDashboardOverview } from "@/hooks/useAnalytics";
import { useReportExport } from "@/hooks/useReports";
import { useCommissionStats } from "@/hooks/useCommissions";
import { useWalletStats } from "@/hooks/useWallet";
import { MonthlyChart } from "@/components/admin/commissions/CommissionsListPage";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { ActivityStats } from "@/components/activity/ActivityStats";
import { ActivityFilters } from "@/components/activity/ActivityFilters";
import {
  ActivityViewSwitcher,
  type ActivityViewMode,
} from "@/components/activity/ActivityViewSwitcher";
import { ActivityTimeline } from "@/components/activity/ActivityTimeline";
import { ActivityTable } from "@/components/activity/ActivityTable";
import { ActivityDetailDrawer } from "@/components/activity/ActivityDetailDrawer";
import { ActivityExportDropdown } from "@/components/activity/ActivityExportDropdown";
import {
  DEFAULT_ACTIVITY_FILTERS,
  toActivityRecord,
  type ActivityFilterState,
  type ActivityRecord,
} from "@/components/activity/activityTypes";
import type { ActivityFeedType } from "@/api/activity";
import { useActivity } from "@/hooks/useActivity";
import { AdminPagination } from "@/components/admin/common/AdminPagination";
import {
  INITIAL_QUICK_ACTIONS,
  INITIAL_RECENT_ACTIVITY,
  type QuickActionCategory,
  type QuickActionItem,
  type QuickActionActivityLog,
} from "@/data/quickActions";
import { QuickActionSearch } from "@/components/quick-actions/QuickActionSearch";
import { RecentlyUsedActions } from "@/components/quick-actions/RecentlyUsedActions";
import { FavoriteActions } from "@/components/quick-actions/FavoriteActions";
import { QuickActionCategoryGroup } from "@/components/quick-actions/QuickActionCategoryGroup";
import { QuickActionActivity } from "@/components/quick-actions/QuickActionActivity";

// Modals and Drawers
import { CreateOrderModal } from "@/components/quick-actions/modals/CreateOrderModal";
import { ProcessPayoutModal } from "@/components/quick-actions/modals/ProcessPayoutModal";
import { usePayoutStats } from "@/hooks/usePayouts";
import { ApproveCommissionModal } from "@/components/quick-actions/modals/ApproveCommissionModal";

export const Route = createFileRoute("/_shell/dashboard/")({
  head: () => ({
    meta: [
      { title: "Dashboard — TST Partner Platform" },
      {
        name: "description",
        content:
          "Revenue, orders, affiliate performance, commissions and payout activity across the TST partner network.",
      },
      { property: "og:title", content: "Dashboard — TST Partner Platform" },
      {
        property: "og:description",
        content: "Track revenue, commissions and partner payouts in one operations dashboard.",
      },
    ],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const [tab, setTab] = useState("overview");
  // Revenue, orders, channels, top partners / courses and activity: one server-computed overview.
  const overview = useDashboardOverview();
  const commissionStats = useCommissionStats();
  const walletStats = useWalletStats();
  const payoutStats = usePayoutStats();
  const runExport = useReportExport();
  const [exporting, setExporting] = useState(false);
  const data = overview.data;
  const summary = data?.summary;
  const maxCourseRevenue = Math.max(1, ...(data?.topCourses ?? []).map((c) => c.revenue));

  async function exportSales() {
    setExporting(true);
    try {
      const filename = await runExport(
        { type: "sales" },
        {
          date: { preset: "30d" },
          courseId: "all",
          affiliateId: "all",
          agentId: "all",
          status: "all",
        },
        "csv",
      );
      toast.success(`${filename} downloaded.`);
    } catch (e) {
      toast.error(errorMessage(e, "The export failed. Please try again."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description="Revenue and orders: last 30 days. Other widgets show their own reporting periods."
        actions={
          <>
            <span className="text-xs text-muted-foreground">
              Revenue, orders and sales export: last 30 days
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => void exportSales()}
              disabled={exporting}
              title="Sales report for the last 30 days (CSV)"
            >
              <Download className="size-4" />
              Export
            </Button>
            <Button asChild size="sm" className="h-9">
              <Link to="/payouts">
                <Wallet className="size-4" />
                Review payouts
              </Link>
            </Button>
          </>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="quick-actions">Quick Actions</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="flex flex-col gap-6">
          <div className="order-1 mb-4 grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Net Revenue"
              error={overview.error}
              value={formatCurrency(summary?.totalRevenue ?? 0)}
              change={summary?.revenueChange ?? undefined}
              changeLabel={summary?.revenueChange === null ? "last 30 days" : "vs previous 30 days"}
              icon={<Coins className="size-4" />}
              loading={overview.loading}
            />
            <StatCard
              label="Total Orders"
              error={overview.error}
              value={formatNumber(summary?.totalOrders ?? 0)}
              change={summary?.ordersChange ?? undefined}
              changeLabel={summary?.ordersChange === null ? "last 30 days" : "vs previous 30 days"}
              icon={<ShoppingCart className="size-4" />}
              loading={overview.loading}
            />
            <StatCard
              label="Active Affiliates"
              error={overview.error}
              value={formatNumber(summary?.activeAffiliates ?? 0)}
              change={summary?.affiliatesChange}
              changeLabel="Active now; new approvals this month"
              icon={<Users className="size-4" />}
              loading={overview.loading}
            />
            <StatCard
              label="Pending Payouts"
              error={payoutStats.error}
              value={formatCurrency(payoutStats.data?.open.amount ?? 0)}
              changeLabel={`Current open requests: ${payoutStats.data?.awaitingReview ?? 0} awaiting review`}
              icon={<Wallet className="size-4" />}
              loading={payoutStats.loading}
            />
          </div>

          <div className="order-2 grid gap-6 xl:grid-cols-3">
            <DataCard
              title="Revenue trend"
              description="Net revenue (payments minus refunds), last 12 months"
              className="xl:col-span-2"
              actions={
                <Button asChild variant="ghost" size="sm">
                  <Link to="/analytics">
                    Details
                    <ArrowUpRight className="size-4" />
                  </Link>
                </Button>
              }
            >
              {overview.loading ? (
                <LoadingState rows={4} />
              ) : overview.error ? (
                <ErrorState onRetry={overview.refetch} />
              ) : (
                <RevenueAreaChart data={data?.revenueSeries ?? []} />
              )}
            </DataCard>

            <DataCard
              title="Revenue by channel"
              description="Share of net revenue, last 30 days (each order counted once)"
            >
              {overview.loading ? (
                <LoadingState rows={4} />
              ) : overview.error ? (
                <ErrorState onRetry={overview.refetch} />
              ) : (data?.channelMix.length ?? 0) === 0 ? (
                <EmptyState title="No revenue in the last 30 days" />
              ) : (
                <ChannelMixChart data={data?.channelMix ?? []} />
              )}
            </DataCard>
          </div>

          <div className="order-4 grid gap-6 lg:grid-cols-2">
            <DataCard
              title="Commission earned"
              description="Payable affiliate commission by month; independent of the 30-day overview"
            >
              {commissionStats.loading ? (
                <LoadingState rows={4} />
              ) : commissionStats.error ? (
                <ErrorState onRetry={commissionStats.refetch} />
              ) : (
                <MonthlyChart data={commissionStats.data?.months ?? []} />
              )}
            </DataCard>

            <DataCard
              title="Recent transactions"
              description="Latest wallet credits and debits across all dates"
              padded={false}
            >
              {walletStats.loading ? (
                <LoadingState rows={4} />
              ) : walletStats.error ? (
                <ErrorState onRetry={walletStats.refetch} />
              ) : (walletStats.data?.recent.length ?? 0) === 0 ? (
                <EmptyState title="No wallet transactions yet" />
              ) : (
                <ul className="divide-y divide-border px-6">
                  {(walletStats.data?.recent ?? []).slice(0, 5).map((item) => (
                    <li key={item.id}>
                      <TransactionRow
                        description={item.description}
                        reference={item.commission?.id ?? item.id}
                        direction={item.direction}
                        amount={item.amount}
                        status={item.status}
                        date={item.createdAt ?? ""}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </DataCard>
          </div>

          <div className="order-3 grid gap-6 xl:grid-cols-3">
            <DataCard
              title="Recent orders"
              description="Latest orders and attributed commission across all dates"
              padded={false}
              className="xl:col-span-2"
              actions={
                <Button asChild variant="ghost" size="sm">
                  <Link to="/orders">View all</Link>
                </Button>
              }
            >
              {overview.loading ? (
                <LoadingState rows={5} />
              ) : overview.error ? (
                <ErrorState onRetry={overview.refetch} />
              ) : (data?.recentOrders ?? []).length === 0 ? (
                <EmptyState title="No orders yet" description="New enrollments will appear here." />
              ) : (
                <div className="overflow-x-auto scrollbar-slim">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="border-b border-border text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                        <th scope="col" className="px-6 py-3 text-left font-medium">
                          Student
                        </th>
                        <th scope="col" className="px-6 py-3 text-left font-medium">
                          Course
                        </th>
                        <th scope="col" className="px-6 py-3 text-right font-medium">
                          Amount
                        </th>
                        <th scope="col" className="px-6 py-3 text-right font-medium">
                          Commission
                        </th>
                        <th scope="col" className="px-6 py-3 text-left font-medium">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data?.recentOrders ?? []).map((order) => (
                        <tr
                          key={order.id}
                          className="border-b border-border/70 transition-colors last:border-0 hover:bg-surface"
                        >
                          <td className="px-6 py-3.5">
                            <p className="font-medium text-foreground">{order.student}</p>
                            <p className="text-xs text-muted-foreground">{order.id}</p>
                          </td>
                          <td className="px-6 py-3.5 text-muted-foreground">{order.course}</td>
                          <td className="tabular px-6 py-3.5 text-right">
                            <CurrencyDisplay amount={order.amount} />
                          </td>
                          <td className="tabular px-6 py-3.5 text-right">
                            <CurrencyDisplay amount={order.commission} tone="positive" />
                          </td>
                          <td className="px-6 py-3.5">
                            <StatusBadge status={order.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </DataCard>

            <DataCard
              title="Recent activity"
              description="Latest actions across the platform"
              padded={false}
            >
              {overview.loading ? (
                <LoadingState rows={5} />
              ) : overview.error ? (
                <ErrorState onRetry={overview.refetch} />
              ) : (data?.recentActivity ?? []).length === 0 ? (
                <EmptyState title="No activity yet" />
              ) : (
                <ul className="divide-y divide-border px-6">
                  {(data?.recentActivity ?? []).map((item) => (
                    <li key={item.id} className="flex gap-3 py-3">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-[10px] font-semibold text-primary">
                        {initials(item.actor)}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm text-foreground">
                          <span className="font-medium">{item.actor}</span> {item.action}
                        </span>
                        <span className="block text-xs text-muted-foreground">{item.time}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </DataCard>
          </div>

          <div className="order-5 grid gap-6 lg:grid-cols-2">
            <DataCard
              title="Affiliate performance"
              description="Top partners by paid referred orders, last 30 days"
              padded={false}
              actions={
                <Button asChild variant="ghost" size="sm">
                  <Link to="/affiliates">View all</Link>
                </Button>
              }
            >
              {overview.loading ? (
                <LoadingState rows={4} />
              ) : overview.error ? (
                <ErrorState onRetry={overview.refetch} />
              ) : (data?.topAffiliates ?? []).length === 0 ? (
                <EmptyState title="No referred sales in the last 30 days" />
              ) : (
                <ul className="divide-y divide-border px-6">
                  {(data?.topAffiliates ?? []).map((affiliate) => (
                    <li key={affiliate.id} className="flex items-center gap-3 py-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
                        {initials(affiliate.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {affiliate.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {affiliate.tier || affiliate.code} · {affiliate.conversions} paid orders
                        </span>
                      </span>
                      <span className="text-right">
                        <CurrencyDisplay
                          amount={affiliate.revenue}
                          compact
                          className="block text-sm"
                        />
                        <CurrencyDisplay
                          amount={affiliate.commissionEarned}
                          compact
                          tone="positive"
                          className="block text-xs"
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </DataCard>

            <DataCard
              title="Top courses"
              description="By net revenue, last 30 days"
              padded={false}
              actions={
                <Button asChild variant="ghost" size="sm">
                  <Link to="/courses">View all</Link>
                </Button>
              }
            >
              {overview.loading ? (
                <LoadingState rows={4} />
              ) : overview.error ? (
                <ErrorState onRetry={overview.refetch} />
              ) : (data?.topCourses ?? []).length === 0 ? (
                <EmptyState title="No course sales in the last 30 days" />
              ) : (
                <ul className="divide-y divide-border px-6">
                  {(data?.topCourses ?? []).map((course) => (
                    <li key={course.id} className="py-3">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {course.title}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {course.category || "Course"} · {formatNumber(course.enrollments)}{" "}
                            enrollments
                          </p>
                        </div>
                        <CurrencyDisplay amount={course.revenue} compact className="text-sm" />
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{
                            width: `${Math.min(100, (Math.max(0, course.revenue) / maxCourseRevenue) * 100)}%`,
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </DataCard>
          </div>
        </TabsContent>

        <TabsContent value="activity">
          <ActivityPanel />
        </TabsContent>

        <TabsContent value="quick-actions">
          <QuickActionsPanel />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function ActivityPanel() {
  // View mode: 'timeline' (default) or 'table'
  const [viewMode, setViewMode] = useState<ActivityViewMode>("timeline");

  // Filters
  const [filters, setFilters] = useState<ActivityFilterState>(DEFAULT_ACTIVITY_FILTERS);
  const [showFilterBar, setShowFilterBar] = useState(true);

  // Selected activity for detail drawer
  const [selectedActivity, setSelectedActivity] = useState<ActivityRecord | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Everything below is the real audit trail, filtered and paginated on the server.
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;
  // A new filter starts again from the first page.
  useEffect(() => setPage(1), [filters]);
  const RANGE: Record<string, "today" | "yesterday" | "7d" | "30d" | "month"> = {
    today: "today",
    yesterday: "yesterday",
    last_7_days: "7d",
    last_30_days: "30d",
    this_month: "month",
  };
  const activity = useActivity({
    search: filters.search,
    type: filters.type === "all" ? "all" : (filters.type as ActivityFeedType),
    user: filters.user,
    status:
      filters.status === "all"
        ? "all"
        : filters.status === "approved" || filters.status === "success"
          ? "completed"
          : (filters.status as "completed" | "pending" | "failed"),
    range: RANGE[filters.dateRange] ?? "30d",
    page,
    pageSize: PAGE_SIZE,
  });
  const availableUsers = activity.data?.users ?? [];
  const filteredActivities = useMemo(
    () => (activity.data?.items ?? []).map(toActivityRecord),
    [activity.data],
  );
  const total = activity.data?.total ?? 0;

  const handleSelectActivity = (activity: ActivityRecord) => {
    setSelectedActivity(activity);
    setDrawerOpen(true);
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_ACTIVITY_FILTERS);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <PageHeader
        title="Activity"
        description="Monitor important activity and events across your platform."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Quick Date Range Select */}
            <Select
              value={filters.dateRange}
              onValueChange={(val) => setFilters((prev) => ({ ...prev, dateRange: val }))}
            >
              <SelectTrigger className="h-9 min-w-[140px] text-xs font-medium">
                <CalendarRange className="size-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue placeholder="Date Range" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="yesterday">Yesterday</SelectItem>
                <SelectItem value="last_7_days">Last 7 days</SelectItem>
                <SelectItem value="last_30_days">Last 30 days</SelectItem>
                <SelectItem value="this_month">This Month</SelectItem>
              </SelectContent>
            </Select>

            {/* Filter Toggle Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFilterBar(!showFilterBar)}
              className={`h-9 gap-1.5 ${!showFilterBar ? "text-muted-foreground" : ""}`}
            >
              <Filter className="size-4" />
              <span>Filter</span>
            </Button>

            {/* Export Dropdown */}
            <ActivityExportDropdown activities={filteredActivities} />
          </div>
        }
      />

      {/* 4 KPI Cards */}
      <div className="mb-6">
        <ActivityStats
          totalCount={activity.data?.stats.total ?? 0}
          todayCount={activity.data?.stats.today ?? 0}
          adminCount={activity.data?.stats.staff ?? 0}
          systemCount={activity.data?.stats.system ?? 0}
          periodLabel={activity.data?.period.label ?? ""}
          loading={activity.loading}
        />
      </div>

      {/* Filter Toolbar */}
      {showFilterBar && (
        <div className="mb-6">
          <ActivityFilters
            filters={filters}
            onFilterChange={setFilters}
            availableUsers={availableUsers}
          />
        </div>
      )}

      {/* Control Bar: View Switcher and Results Count */}
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-foreground">
            {total} {total === 1 ? "activity" : "activities"}
          </span>
          {(filters.search ||
            filters.type !== "all" ||
            filters.user !== "all" ||
            filters.status !== "all" ||
            filters.dateRange !== "last_30_days") && (
            <span className="text-xs text-muted-foreground">(filtered)</span>
          )}
        </div>

        {/* View Switcher: Timeline vs Table */}
        <ActivityViewSwitcher view={viewMode} onViewChange={setViewMode} />
      </div>

      {/* Main Content Area */}
      {activity.loading ? (
        <LoadingState rows={6} />
      ) : activity.error ? (
        <ErrorState onRetry={activity.refetch} />
      ) : viewMode === "timeline" ? (
        <ActivityTimeline
          activities={filteredActivities}
          onSelectActivity={handleSelectActivity}
          onResetFilters={handleResetFilters}
        />
      ) : (
        <ActivityTable
          activities={filteredActivities}
          onSelectActivity={handleSelectActivity}
          onResetFilters={handleResetFilters}
        />
      )}

      {total > PAGE_SIZE ? (
        <AdminPagination
          label="Activity pagination"
          page={activity.data?.page ?? page}
          pageCount={activity.data?.totalPages ?? 1}
          pageSize={PAGE_SIZE}
          pageSizes={[PAGE_SIZE]}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={() => undefined}
        />
      ) : null}

      {/* Detail Slide-Over Drawer */}
      <ActivityDetailDrawer
        activity={selectedActivity}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
    </div>
  );
}

const QUICK_ACTION_CATEGORIES: QuickActionCategory[] = [
  "Management",
  "Partners",
  "Financial",
  "Loyalty",
  "Communication",
];

/** Quick actions that open a real dialog here; the rest go to their page. */
const DIALOG_ACTIONS = ["create-order", "process-payout", "approve-commission"];

/** Favourites a first visit starts with; after that the browser's saved choices win. */
const SA_DEFAULT_FAVORITES = INITIAL_QUICK_ACTIONS.filter((a) => a.favorite).map((a) => a.id);

function QuickActionsPanel() {
  // Favourites and last use are kept in this browser (survive reloads); no invented history.
  const { prefs, toggleFavorite, markUsed } = useQuickActionPrefs({
    storageKey: "tst.superAdmin.quickActions",
    defaultFavorites: SA_DEFAULT_FAVORITES,
  });
  const actions = useMemo<QuickActionItem[]>(
    () =>
      INITIAL_QUICK_ACTIONS.map((a) => {
        const used = prefs.recent.find((r) => r.id === a.id);
        return {
          ...a,
          favorite: prefs.favorites.includes(a.id),
          lastUsed: used ? formatRelative(used.usedAt) : null,
        };
      }),
    [prefs],
  );
  const [searchQuery, setSearchQuery] = useState("");
  // Results of dialogs completed here; kept for this session only (they name records).
  const [recentActivity, setRecentActivity] =
    useState<QuickActionActivityLog[]>(INITIAL_RECENT_ACTIVITY);

  // Active modal/drawer state
  const [activeActionId, setActiveActionId] = useState<string | null>(null);

  // Toggle favorite
  const handleToggleFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    toggleFavorite(id);
  };

  const navigate = useNavigate();
  // Create order, process payout and approve commission open their real dialogs; every other
  // action opens the real page for the task.
  const handleSelectAction = (action: QuickActionItem) => {
    if (DIALOG_ACTIONS.includes(action.id)) {
      setActiveActionId(action.id);
      return;
    }
    markUsed(action.id);
    void navigate({ to: action.route as "/dashboard" });
  };

  // Record successful action execution
  const handleActionSuccess = (action: QuickActionItem, detail: string) => {
    // 1. Remember the use (persisted)
    markUsed(action.id);

    // 2. Prepend to this session's activity log, with the real time of the action
    const newLog: QuickActionActivityLog = {
      id: `QACT-${Date.now().toString().slice(-4)}`,
      actionTitle: action.title,
      targetName: detail,
      timestamp: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
      type: action.id.split("-")[1] || "general",
      status: "success",
    };
    setRecentActivity((prev) => [newLog, ...prev.slice(0, 5)]);
  };

  // Filter actions based on search
  const filteredActions = useMemo(() => {
    if (!searchQuery.trim()) return actions;
    const q = searchQuery.toLowerCase().trim();

    return actions.filter((action) => {
      const matchTitle = action.title.toLowerCase().includes(q);
      const matchDesc = action.description.toLowerCase().includes(q);
      const matchCat = action.category.toLowerCase().includes(q);
      const matchTags = action.tags.some((t) => t.toLowerCase().includes(q));
      return matchTitle || matchDesc || matchCat || matchTags;
    });
  }, [actions, searchQuery]);

  // Favorites list (only when not actively searching)
  const favoriteActions = useMemo(() => {
    return actions.filter((a) => a.favorite);
  }, [actions]);

  // Find currently active action item
  const currentAction = actions.find((a) => a.id === activeActionId) || null;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <PageHeader
        title="Quick Actions"
        description="Quickly access the most frequently used actions across your platform."
        actions={
          <div className="flex items-center gap-2">
            <QuickActionSearch query={searchQuery} onQueryChange={setSearchQuery} />
          </div>
        }
      />

      <div className="space-y-8">
        {/* If searching and no matches found */}
        {filteredActions.length === 0 ? (
          <EmptyState
            title="No quick actions found"
            description="Try searching for another action."
            action={
              <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
                Clear search
              </Button>
            }
          />
        ) : (
          <>
            {/* Show Recently Used only when not filtering */}
            {!searchQuery && (
              <RecentlyUsedActions actions={actions} onSelect={handleSelectAction} />
            )}

            {/* Show Favorite Actions only when not filtering and favorites exist */}
            {!searchQuery && favoriteActions.length > 0 && (
              <FavoriteActions
                favorites={favoriteActions}
                onSelect={handleSelectAction}
                onToggleFavorite={handleToggleFavorite}
              />
            )}

            {/* Categorized Action Grids */}
            <div className="space-y-8">
              {QUICK_ACTION_CATEGORIES.map((category) => {
                const categoryActions = filteredActions.filter((a) => a.category === category);
                return (
                  <QuickActionCategoryGroup
                    key={category}
                    category={category}
                    actions={categoryActions}
                    onSelect={handleSelectAction}
                    onToggleFavorite={handleToggleFavorite}
                  />
                );
              })}
            </div>

            {/* Recent Action Activity */}
            {!searchQuery && (
              <div className="pt-4">
                <QuickActionActivity activityLogs={recentActivity} />
              </div>
            )}
          </>
        )}
      </div>

      {/* Real dialogs: Create Order */}
      <CreateOrderModal
        open={activeActionId === "create-order"}
        onOpenChange={(open) => !open && setActiveActionId(null)}
        onSuccess={(details) => {
          if (currentAction) handleActionSuccess(currentAction, details);
        }}
      />

      {/* 4. Process Payout */}
      <ProcessPayoutModal
        open={activeActionId === "process-payout"}
        onOpenChange={(open) => !open && setActiveActionId(null)}
        onSuccess={(details) => {
          if (currentAction) handleActionSuccess(currentAction, details);
        }}
      />

      {/* 5. Approve Commission */}
      <ApproveCommissionModal
        open={activeActionId === "approve-commission"}
        onOpenChange={(open) => !open && setActiveActionId(null)}
        onSuccess={(details) => {
          if (currentAction) handleActionSuccess(currentAction, details);
        }}
      />
    </div>
  );
}
