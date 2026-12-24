import { useState, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Bell,
  BellRing,
  Coins,
  ShoppingCart,
  Users,
  ShieldCheck,
  CheckCircle2,
  CheckCheck,
  Trash2,
  Filter,
  Search,
  Settings,
  ExternalLink,
  Clock,
  Sparkles,
  Inbox,
  Eye,
  RefreshCw,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { StatCard } from "@/components/common/StatCard";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AppNotification } from "@/api/notifications";
import { AdminPagination } from "@/components/admin/common/AdminPagination";
import { fullTime, relativeTime } from "@/components/admin/notifications/notificationMeta";
import { useNotificationActions, useNotificationList } from "@/hooks/useNotifications";

type NotificationItem = {
  id: string;
  title: string;
  body: string;
  time: string;
  type: "payout" | "order" | "partner" | "system";
  unread: boolean;
  link?: string;
  date?: string;
};

/** A real notification in this page's shape (the server already filtered and paginated). */
function toItem(n: AppNotification): NotificationItem {
  return {
    id: n.id,
    title: n.title,
    body: n.message,
    time: relativeTime(n.createdAt),
    type: (["payout", "order", "partner", "system"].includes(n.category)
      ? n.category
      : "system") as NotificationItem["type"],
    unread: !n.isRead,
    ...(n.actionUrl ? { link: n.actionUrl } : {}),
    date: fullTime(n.createdAt),
  };
}

const PAGE_SIZE = 20;

export const Route = createFileRoute("/_shell/notifications/")({
  head: () => ({
    meta: [
      { title: "Notifications — TST Platform" },
      {
        name: "description",
        content:
          "Real-time alerts across payout submissions, student admissions, commission approvals, and security events.",
      },
      { property: "og:title", content: "Notifications — TST Platform" },
    ],
  }),
  component: NotificationsIndexPage,
});

const typeConfig = {
  payout: {
    label: "Financial & Payout",
    icon: Coins,
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    avatarBg: "bg-amber-500/10 text-amber-600",
  },
  order: {
    label: "Course Admission",
    icon: ShoppingCart,
    badgeClass: "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400",
    avatarBg: "bg-blue-500/10 text-blue-600",
  },
  partner: {
    label: "Partner Network",
    icon: Users,
    badgeClass: "border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-400",
    avatarBg: "bg-purple-500/10 text-purple-600",
  },
  system: {
    label: "System & Escrow",
    icon: ShieldCheck,
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    avatarBg: "bg-emerald-500/10 text-emerald-600",
  },
};

// Slightly different labels used by the Unread panel's own typeConfig (kept separate
// to preserve that panel's original copy/styling exactly).
const unreadTypeConfig = {
  payout: {
    label: "Payout",
    icon: Coins,
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
    avatarBg: "bg-amber-500/10 text-amber-600",
  },
  order: {
    label: "Admission",
    icon: ShoppingCart,
    badgeClass: "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400",
    avatarBg: "bg-blue-500/10 text-blue-600",
  },
  partner: {
    label: "Partner",
    icon: Users,
    badgeClass: "border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-400",
    avatarBg: "bg-purple-500/10 text-purple-600",
  },
  system: {
    label: "System",
    icon: ShieldCheck,
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    avatarBg: "bg-emerald-500/10 text-emerald-600",
  },
};

function NotificationsIndexPage() {
  const [filterType, setFilterTypeRaw] = useState<string>("all");
  const [searchQuery, setSearchQueryRaw] = useState("");
  const [page, setPage] = useState(1);
  const [selectedNotification, setSelectedNotification] = useState<NotificationItem | null>(null);
  const setFilterType = (v: string) => {
    setFilterTypeRaw(v);
    setPage(1);
  };
  const setSearchQuery = (v: string) => {
    setSearchQueryRaw(v);
    setPage(1);
  };
  const list = useNotificationList({
    tab: filterType,
    search: searchQuery,
    page,
    pageSize: PAGE_SIZE,
  });
  const actions = useNotificationActions();
  const counts = list.data?.counts;
  const notifications = useMemo(() => (list.data?.items ?? []).map(toItem), [list.data]);
  const filteredNotifications = notifications;
  const allCount = counts?.["all"]?.total ?? 0;
  const unreadCount = list.data?.unreadCount ?? 0;
  const payoutAlerts = counts?.["payout"]?.total ?? 0;
  const orderAlerts = counts?.["order"]?.total ?? 0;
  const systemAlerts = counts?.["system"]?.total ?? 0;

  const handleMarkAsRead = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    void actions
      .setRead([id], true)
      .then(() => toast.success("Notification marked as read"))
      .catch(() => toast.error("Couldn't mark the notification as read. Try again."));
  };

  const handleMarkAllAsRead = () => {
    void actions
      .markAllRead({})
      .then((r) => toast.success(`${r.changed} notifications marked as read`))
      .catch(() => toast.error("Couldn't mark notifications as read. Try again."));
  };

  const handleDelete = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    void actions
      .remove([id])
      .then(() =>
        toast.info("Notification dismissed", {
          action: {
            label: "Undo",
            onClick: () =>
              void actions
                .restore([id])
                .catch(() => toast.error("Couldn't restore notification. Try again.")),
          },
        }),
      )
      .catch(() => toast.error("Couldn't dismiss notification. Try again."));
  };

  const openItem = (item: NotificationItem) => {
    setSelectedNotification(item);
    if (item.unread)
      void actions
        .setRead([item.id], true)
        .catch(() => toast.error("Couldn't mark the notification as read. Try again."));
  };

  return (
    <PageContainer>
      <PageHeader
        title="Notifications"
        description="Real-time alerts across payout submissions, student admissions, commission approvals, and security events."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleMarkAllAsRead}
              disabled={unreadCount === 0}
              className="gap-1.5"
            >
              <CheckCheck className="size-3.5" />
              Mark All as Read
            </Button>
            <Link to="/settings">
              <Button variant="default" size="sm" className="gap-1.5">
                <Settings className="size-3.5" />
                Notification Settings
              </Button>
            </Link>
          </div>
        }
      />

      {/* KPI StatCards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Unread Notifications"
          value={unreadCount.toString()}
          changeLabel="Requires staff attention"
          icon={<BellRing className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Financial & Payouts"
          value={payoutAlerts.toString()}
          changeLabel="Withdrawal requests & batch settlements"
          icon={<Coins className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Admissions & Orders"
          value={orderAlerts.toString()}
          changeLabel="Tuition payments & student signups"
          icon={<ShoppingCart className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
        <StatCard
          label="Escrow & Security"
          value={systemAlerts.toString()}
          changeLabel="Clearance windows & access logs"
          icon={<ShieldCheck className="size-4" />}
          loading={list.loading}
          error={list.error}
        />
      </div>

      <Tabs defaultValue="all">
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="unread">Unread</TabsTrigger>
        </TabsList>

        <TabsContent value="all">
          {/* Main Feed Container */}
          <div className="space-y-4">
            {/* Filter and Search Bar */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              {/* Quick Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card p-1 shadow-sm">
                <button
                  type="button"
                  onClick={() => setFilterType("all")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    filterType === "all"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  All Alerts ({allCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType("unread")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    filterType === "unread"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Unread ({unreadCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType("payout")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    filterType === "payout"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Payouts ({payoutAlerts})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType("order")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    filterType === "order"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Admissions ({orderAlerts})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType("system")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    filterType === "system"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  System ({systemAlerts})
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  placeholder="Search notifications..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 pl-8 text-xs"
                />
              </div>
            </div>

            {/* Notifications Feed List */}
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
              {list.loading ? (
                <div className="py-16 text-center text-sm text-muted-foreground">
                  Loading notifications…
                </div>
              ) : list.error ? (
                <div className="py-16 text-center">
                  <p className="text-sm font-semibold text-foreground">
                    We couldn't load your notifications
                  </p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={list.refetch}>
                    Try again
                  </Button>
                </div>
              ) : filteredNotifications.length === 0 ? (
                <div className="py-16 text-center">
                  <Inbox className="mx-auto size-10 text-muted-foreground opacity-40" />
                  <p className="mt-3 text-sm font-semibold text-foreground">
                    No notifications found
                  </p>
                  <p className="text-xs text-muted-foreground">
                    You are all caught up! Adjust filters or search criteria.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {filteredNotifications.map((item) => {
                    const conf = typeConfig[item.type] || typeConfig.system;
                    const Icon = conf.icon;

                    return (
                      <div
                        key={item.id}
                        onClick={() => openItem(item)}
                        className={`group flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between cursor-pointer transition-colors ${
                          item.unread
                            ? "bg-primary-soft/15 hover:bg-primary-soft/25"
                            : "hover:bg-surface/60"
                        }`}
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div
                            className={`grid size-10 shrink-0 place-items-center rounded-lg ${conf.avatarBg}`}
                          >
                            <Icon className="size-5" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p
                                className={`text-sm truncate ${item.unread ? "font-bold text-foreground" : "font-medium text-foreground/90"}`}
                              >
                                {item.title}
                              </p>
                              {item.unread && (
                                <span className="size-2 rounded-full bg-primary shrink-0" />
                              )}
                              <Badge
                                variant="outline"
                                className={`text-[10px] px-1.5 py-0 ${conf.badgeClass}`}
                              >
                                {conf.label}
                              </Badge>
                            </div>

                            <p className="mt-0.5 text-xs text-muted-foreground line-clamp-1">
                              {item.body}
                            </p>

                            <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground/70">
                              <span className="flex items-center gap-1">
                                <Clock className="size-3" />
                                {item.time}
                              </span>
                              {item.date && <span>· {item.date}</span>}
                            </div>
                          </div>
                        </div>

                        {/* Action buttons on hover */}
                        <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                          {item.link && (
                            <Link to={item.link} onClick={(e) => e.stopPropagation()}>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 text-xs text-primary font-medium"
                              >
                                <span>Open</span>
                                <ExternalLink className="size-3" />
                              </Button>
                            </Link>
                          )}

                          {item.unread ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-muted-foreground hover:text-foreground"
                              onClick={(e) => handleMarkAsRead(item.id, e)}
                            >
                              <CheckCircle2 className="size-3.5 mr-1" />
                              Mark read
                            </Button>
                          ) : null}

                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground/60 hover:text-destructive"
                            onClick={(e) => handleDelete(item.id, e)}
                            title="Dismiss notification"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {list.data && list.data.total > PAGE_SIZE ? (
            <AdminPagination
              label="Notifications pagination"
              page={list.data.page}
              pageCount={list.data.totalPages}
              pageSize={PAGE_SIZE}
              pageSizes={[PAGE_SIZE]}
              total={list.data.total}
              onPageChange={setPage}
              onPageSizeChange={() => undefined}
            />
          ) : null}

          {/* Selected Notification Dialog */}
          {selectedNotification && (
            <Dialog
              open={Boolean(selectedNotification)}
              onOpenChange={(open) => !open && setSelectedNotification(null)}
            >
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className={typeConfig[selectedNotification.type]?.badgeClass}
                    >
                      {typeConfig[selectedNotification.type]?.label}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {selectedNotification.time}
                    </span>
                  </div>
                  <DialogTitle className="text-base mt-2">{selectedNotification.title}</DialogTitle>
                  <DialogDescription className="text-xs">
                    Alert ID: {selectedNotification.id}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3 py-2 text-xs">
                  <div className="rounded-lg border border-border bg-surface/50 p-3.5 text-foreground leading-relaxed">
                    {selectedNotification.body}
                  </div>

                  {selectedNotification.date && (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Timestamp:</span>
                      <span className="font-mono">{selectedNotification.date}</span>
                    </div>
                  )}
                </div>

                <DialogFooter className="gap-2">
                  <Button variant="outline" size="sm" onClick={() => setSelectedNotification(null)}>
                    Close
                  </Button>

                  {selectedNotification.link && (
                    <Link
                      to={selectedNotification.link}
                      onClick={() => setSelectedNotification(null)}
                    >
                      <Button variant="default" size="sm" className="gap-1.5">
                        <span>Go to Action Target</span>
                        <ExternalLink className="size-3.5" />
                      </Button>
                    </Link>
                  )}
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </TabsContent>

        <TabsContent value="unread">
          <UnreadNotificationsPanel />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function UnreadNotificationsPanel() {
  const list = useNotificationList({ tab: "unread", pageSize: 50 });
  const actions = useNotificationActions();
  const notifications = useMemo(() => (list.data?.items ?? []).map(toItem), [list.data]);

  const handleMarkAsRead = (id: string) => {
    void actions
      .setRead([id], true)
      .then(() => toast.success("Marked as read"))
      .catch(() => toast.error("Couldn't mark the notification as read. Try again."));
  };

  const handleMarkAllAsRead = () => {
    void actions
      .markAllRead({})
      .then((r) => toast.success(`${r.changed} notifications marked as read`))
      .catch(() => toast.error("Couldn't mark notifications as read. Try again."));
  };

  const handleDelete = (id: string) => {
    void actions
      .remove([id])
      .then(() =>
        toast.info("Notification dismissed", {
          action: {
            label: "Undo",
            onClick: () =>
              void actions
                .restore([id])
                .catch(() => toast.error("Couldn't restore notification. Try again.")),
          },
        }),
      )
      .catch(() => toast.error("Couldn't dismiss notification. Try again."));
  };

  return (
    <>
      <PageHeader
        title="Unread Notifications"
        description="Action items requiring staff review, payment authorizations, and enrollment verifications."
        actions={
          <div className="flex items-center gap-2">
            <Link to="/notifications">
              <Button variant="outline" size="sm" className="gap-1.5">
                <ArrowLeft className="size-3.5" />
                All Notifications
              </Button>
            </Link>
            <Button
              variant="default"
              size="sm"
              onClick={handleMarkAllAsRead}
              disabled={notifications.length === 0}
              className="gap-1.5"
            >
              <CheckCheck className="size-3.5" />
              Mark All as Read
            </Button>
          </div>
        }
      />

      {/* Unread Alerts Feed */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
        {notifications.length === 0 ? (
          <div className="py-20 text-center">
            <CheckCircle2 className="mx-auto size-12 text-emerald-500 opacity-80" />
            <p className="mt-3 text-base font-semibold text-foreground">You are all caught up!</p>
            <p className="text-xs text-muted-foreground mt-1">
              There are no unread notifications requiring your attention.
            </p>
            <div className="mt-4">
              <Link to="/notifications">
                <Button variant="outline" size="sm">
                  View Notification History
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {notifications.map((item) => {
              const conf = unreadTypeConfig[item.type] || unreadTypeConfig.system;
              const Icon = conf.icon;

              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between bg-primary-soft/10 hover:bg-primary-soft/20 transition-colors"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`grid size-10 shrink-0 place-items-center rounded-lg ${conf.avatarBg}`}
                    >
                      <Icon className="size-5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-foreground truncate">{item.title}</p>
                        <span className="size-2 rounded-full bg-primary shrink-0" />
                        <Badge
                          variant="outline"
                          className={`text-[10px] px-1.5 py-0 ${conf.badgeClass}`}
                        >
                          {conf.label}
                        </Badge>
                      </div>

                      <p className="mt-0.5 text-xs text-muted-foreground">{item.body}</p>

                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground/70">
                        <span className="flex items-center gap-1">
                          <Clock className="size-3" />
                          {item.time}
                        </span>
                        {item.date && <span>· {item.date}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                    {item.link && (
                      <Link to={item.link}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1 text-xs text-primary font-medium"
                        >
                          <span>Action</span>
                          <ExternalLink className="size-3" />
                        </Button>
                      </Link>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1"
                      onClick={() => handleMarkAsRead(item.id)}
                    >
                      <CheckCircle2 className="size-3.5 text-emerald-500" />
                      Mark Read
                    </Button>

                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground/60 hover:text-destructive"
                      onClick={() => handleDelete(item.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
