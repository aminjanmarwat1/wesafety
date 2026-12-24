import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BellOff,
  CheckCheck,
  CheckCircle2,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  RotateCcw,
  Search,
  SearchX,
  Trash2,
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
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useNotificationMutations, useNotifications } from "@/hooks/useAdminNotifications";
import { cn } from "@/lib/utils";
import {
  NOTIFICATION_TABS,
  type AdminNotification,
  type NotificationQuery,
} from "@/components/admin/notifications/notificationTypes";
import { AdminPagination } from "../common/AdminPagination";
import { SelectCheckbox } from "../common/SelectCheckbox";
import { CategoryBadge, NotificationIcon } from "./NotificationBits";
import { NotificationDrawer } from "./NotificationDrawer";
import {
  DATE_OPTIONS,
  NOTIFICATION_PAGE_SIZE,
  TAB_LABEL,
  dayGroup,
  fullTime,
  relativeTime,
} from "./notificationMeta";

export type NotificationPageState = NotificationQuery;

function ListSkeleton() {
  return (
    <ul className="divide-y divide-border" aria-busy="true" aria-label="Loading notifications">
      {Array.from({ length: 7 }, (_, i) => (
        <li key={i} className="flex items-start gap-4 px-5 py-4">
          <Skeleton className="mt-1 size-4 rounded-sm" />
          <Skeleton className="size-10 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4" style={{ width: `${45 + ((i * 17) % 35)}%` }} />
            <Skeleton className="h-3.5" style={{ width: `${60 + ((i * 23) % 30)}%` }} />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-3 w-14" />
        </li>
      ))}
    </ul>
  );
}

function Empty({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="relative mb-5">
        <span
          className="absolute inset-0 -m-3 rounded-full bg-primary-soft/60 blur-md"
          aria-hidden="true"
        />
        <span className="relative grid size-14 place-items-center rounded-2xl border border-border bg-card text-primary shadow-card">
          {icon}
        </span>
      </div>
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function NotificationCenterPage({
  state,
  selectedId,
  onChange,
  onReset,
  onSelect,
}: {
  state: NotificationPageState;
  selectedId: string | null;
  onChange: (patch: Partial<NotificationPageState>) => void;
  onReset: () => void;
  onSelect: (id: string | null) => void;
}) {
  const list = useNotifications(state);
  const m = useNotificationMutations();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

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

  // Selection is per page and view.
  const viewKey = JSON.stringify(state);
  const [pickedFor, setPickedFor] = useState(viewKey);
  if (pickedFor !== viewKey) {
    setPickedFor(viewKey);
    setPicked(new Set());
  }

  const data = list.data;
  const items = data?.items ?? [];
  const tabUnread = data?.counts[state.tab].unread ?? 0;
  const filtered = state.search !== "" || state.priority !== "all" || state.date !== "all";
  const allPicked = items.length > 0 && items.every((n) => picked.has(n.id));
  const somePicked = items.some((n) => picked.has(n.id));
  const pickedItems = items.filter((n) => picked.has(n.id));

  async function remove(targets: AdminNotification[]) {
    try {
      const removed = await m.remove(targets.map((n) => n.id));
      if (targets.some((n) => n.id === selectedId)) onSelect(null);
      setPicked(new Set());
      toast.success(
        removed.length === 1 ? "Notification deleted." : `${removed.length} notifications deleted.`,
        {
          action: {
            label: "Undo",
            onClick: () =>
              void m.restore(removed).catch(() => toast.error("Couldn't restore. Try again.")),
          },
        },
      );
    } catch {
      toast.error("Couldn't delete. Try again.");
    }
  }

  async function markPicked(read: boolean) {
    setBusy(true);
    try {
      await m.setRead(
        pickedItems.map((n) => n.id),
        read,
      );
      toast.success(`${pickedItems.length} marked as ${read ? "read" : "unread"}.`);
      setPicked(new Set());
    } catch {
      toast.error("Couldn't update notifications. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function markAll() {
    setBusy(true);
    try {
      const n = await m.markAllRead({
        tab: state.tab,
        search: state.search,
        priority: state.priority,
        date: state.date,
      });
      toast.success(
        n
          ? `${n} ${n === 1 ? "notification" : "notifications"} marked as read.`
          : "You're all caught up.",
      );
    } catch {
      toast.error("Couldn't mark notifications as read. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // Group the page by day.
  const groups: { label: string; items: AdminNotification[] }[] = [];
  for (const n of items) {
    const label = dayGroup(n.createdAt);
    const g = groups.at(-1);
    if (g && g.label === label) g.items.push(n);
    else groups.push({ label, items: [n] });
  }

  return (
    <PageContainer>
      <PageHeader
        title="Notifications"
        description="Orders, students, partners, money and platform updates that need your attention."
        actions={
          <Button
            size="sm"
            className="h-9"
            onClick={() => void markAll()}
            disabled={busy || tabUnread === 0}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCheck className="size-4" />}
            Mark all as read
          </Button>
        }
      />

      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Notification categories"
          className="relative flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
        >
          {NOTIFICATION_TABS.map((t) => {
            const active = state.tab === t;
            const c = data?.counts[t];
            const badge = t === "all" || t === "unread" ? c?.unread : c?.unread || undefined;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChange({ tab: t })}
                className={cn(
                  "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {TAB_LABEL[t]}
                {badge ? (
                  <span
                    className={cn(
                      "tabular min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-primary-soft text-primary",
                    )}
                    aria-label={`${badge} unread`}
                  >
                    {badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <section
          className="overflow-hidden rounded-xl border border-border bg-card shadow-card"
          aria-label="Notifications"
        >
          <div className="flex flex-col gap-3 border-b border-border p-3 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="pl-2">
                <SelectCheckbox
                  checked={allPicked ? true : somePicked ? "indeterminate" : false}
                  onCheckedChange={(v) =>
                    setPicked(v ? new Set(items.map((n) => n.id)) : new Set())
                  }
                  label="Select all on this page"
                />
              </span>
              {somePicked ? (
                <div className="flex flex-wrap items-center gap-2" aria-live="polite">
                  <span className="text-sm font-medium">{pickedItems.length} selected</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => void markPicked(true)}
                  >
                    <MailOpen className="size-3.5" />
                    Mark read
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => void markPicked(false)}
                  >
                    <Mail className="size-3.5" />
                    Mark unread
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-destructive hover:text-destructive"
                    onClick={() => void remove(pickedItems)}
                  >
                    <Trash2 className="size-3.5" />
                    Delete
                  </Button>
                </div>
              ) : (
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder="Search notifications…"
                    aria-label="Search notifications"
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
              )}
            </div>
            <div className="flex items-center gap-2">
              <Select
                value={state.priority}
                onValueChange={(v) => onChange({ priority: v as NotificationQuery["priority"] })}
              >
                <SelectTrigger className="h-9 w-40 text-xs" aria-label="Priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All priorities</SelectItem>
                  <SelectItem value="high">High priority</SelectItem>
                  <SelectItem value="normal">Normal</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={state.date}
                onValueChange={(v) => onChange({ date: v as NotificationQuery["date"] })}
              >
                <SelectTrigger className="h-9 w-36 text-xs" aria-label="Date">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DATE_OPTIONS.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {filtered || searchDraft ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 text-muted-foreground"
                  onClick={onReset}
                >
                  <RotateCcw className="size-3.5" />
                  Reset
                </Button>
              ) : null}
            </div>
          </div>

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.error ? (
              <div className="py-10">
                <ErrorState
                  title="We couldn't load notifications"
                  description="Check your connection and try again."
                  onRetry={list.refetch}
                />
              </div>
            ) : list.loading ? (
              <ListSkeleton />
            ) : items.length === 0 ? (
              filtered ? (
                <Empty
                  icon={<SearchX className="size-6" />}
                  title="No notifications match"
                  description="Try a different search, priority or date."
                  action={
                    <Button variant="outline" size="sm" onClick={onReset}>
                      Clear filters
                    </Button>
                  }
                />
              ) : state.tab === "unread" ? (
                <Empty
                  icon={<CheckCircle2 className="size-6" />}
                  title="You're all caught up"
                  description="There's nothing unread. New notifications will appear here as they arrive."
                  action={
                    <Button variant="outline" size="sm" onClick={() => onChange({ tab: "all" })}>
                      View all notifications
                    </Button>
                  }
                />
              ) : data && data.counts.all.total === 0 ? (
                <Empty
                  icon={<Inbox className="size-6" />}
                  title="No notifications yet"
                  description="When orders come in, students join or payouts need review, you'll see it here."
                />
              ) : (
                <Empty
                  icon={<BellOff className="size-6" />}
                  title={`No ${TAB_LABEL[state.tab].toLowerCase()} notifications`}
                  description="Nothing in this category right now."
                  action={
                    <Button variant="outline" size="sm" onClick={() => onChange({ tab: "all" })}>
                      View all notifications
                    </Button>
                  }
                />
              )
            ) : (
              groups.map((g) => (
                <div key={g.label}>
                  <h3 className="sticky top-16 z-[1] border-b border-border bg-surface/95 px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">
                    {g.label}
                  </h3>
                  <ul className="divide-y divide-border">
                    {g.items.map((n) => (
                      <li
                        key={n.id}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest("button,a,[role=checkbox]")) return;
                          onSelect(n.id);
                        }}
                        className={cn(
                          "group relative flex cursor-pointer items-start gap-4 px-5 py-4 transition-colors hover:bg-surface/70",
                          !n.read && "bg-primary-soft/25",
                          selectedId === n.id && "bg-primary-soft/50",
                        )}
                      >
                        {!n.read ? (
                          <span
                            className="absolute inset-y-0 left-0 w-0.5 bg-primary"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="mt-3">
                          <SelectCheckbox
                            checked={picked.has(n.id)}
                            onCheckedChange={(v) =>
                              setPicked((prev) => {
                                const next = new Set(prev);
                                if (v) next.add(n.id);
                                else next.delete(n.id);
                                return next;
                              })
                            }
                            label={`Select “${n.title}”`}
                          />
                        </span>
                        <NotificationIcon kind={n.kind} category={n.category} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => onSelect(n.id)}
                              className={cn(
                                "min-w-0 rounded-sm text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                n.read
                                  ? "font-medium text-foreground/90"
                                  : "font-semibold text-foreground",
                              )}
                            >
                              {!n.read ? <span className="sr-only">Unread: </span> : null}
                              {n.title}
                            </button>
                            <span className="flex shrink-0 items-center gap-2">
                              <time
                                dateTime={n.createdAt}
                                title={fullTime(n.createdAt)}
                                className="whitespace-nowrap text-xs text-muted-foreground"
                              >
                                {relativeTime(n.createdAt)}
                              </time>
                              {!n.read ? (
                                <span
                                  className="size-2 rounded-full bg-primary"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">
                            {n.description}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <CategoryBadge category={n.category} />
                            {n.priority === "high" ? (
                              <span className="font-medium text-destructive">High priority</span>
                            ) : null}
                            <span className="truncate">{n.actor}</span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1 self-center opacity-100 transition-opacity lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            aria-label={
                              n.read ? `Mark “${n.title}” as unread` : `Mark “${n.title}” as read`
                            }
                            title={n.read ? "Mark as unread" : "Mark as read"}
                            onClick={() =>
                              void m
                                .setRead([n.id], !n.read)
                                .catch(() =>
                                  toast.error("Couldn't update notification. Try again."),
                                )
                            }
                          >
                            {n.read ? <Mail className="size-4" /> : <MailOpen className="size-4" />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground hover:text-destructive"
                            aria-label={`Delete “${n.title}”`}
                            title="Delete"
                            onClick={() => void remove([n])}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>

          {data && data.total > NOTIFICATION_PAGE_SIZE ? (
            <div className="border-t border-border px-5 py-3">
              <AdminPagination
                label="Notifications pagination"
                page={data.page}
                pageCount={data.pageCount}
                pageSize={state.pageSize}
                pageSizes={[NOTIFICATION_PAGE_SIZE]}
                total={data.total}
                onPageChange={(page) => onChange({ page })}
                onPageSizeChange={() => {}}
              />
            </div>
          ) : null}
        </section>
      </div>

      <NotificationDrawer
        id={selectedId}
        onClose={() => onSelect(null)}
        onDelete={(n) => void remove([n])}
      />
    </PageContainer>
  );
}
