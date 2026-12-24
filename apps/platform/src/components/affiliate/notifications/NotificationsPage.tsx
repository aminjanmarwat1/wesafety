import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BellOff,
  CheckCheck,
  Circle,
  CircleCheck,
  Loader2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useAffiliateMutations, useNotifications } from "@/hooks/useAffiliatePortal";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  AffiliateNotification,
  NotificationTarget,
  NotificationsQuery,
} from "./notificationMeta";
import { AdminPagination } from "../../admin/common/AdminPagination";
import {
  CATEGORY_LABEL,
  NOTIFICATION_KIND,
  NOTIFICATION_TABS,
  dateGroup,
  timeAgo,
} from "./notificationMeta";

const linkClass =
  "inline-flex items-center gap-1 rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** "View …" link to whatever the notification is about. */
function TargetLink({ target, onOpen }: { target: NotificationTarget; onOpen: () => void }) {
  const arrow = <ArrowRight className="size-3" />;
  switch (target.page) {
    case "referral":
      return (
        <Link
          to="/affiliate/referrals"
          search={{ ref: target.id }}
          onClick={onOpen}
          className={linkClass}
        >
          View referral {arrow}
        </Link>
      );
    case "commission":
      return (
        <Link
          to="/affiliate/commissions"
          search={{ c: target.id }}
          onClick={onOpen}
          className={linkClass}
        >
          View commission {arrow}
        </Link>
      );
    case "payout":
      return (
        <Link
          to="/affiliate/payouts"
          search={{ p: target.id }}
          onClick={onOpen}
          className={linkClass}
        >
          View payout {arrow}
        </Link>
      );
    case "campaign":
      return (
        <Link
          to="/affiliate/campaigns/$id"
          params={{ id: target.id }}
          onClick={onOpen}
          className={linkClass}
        >
          View your campaign {arrow}
        </Link>
      );
    case "campaigns":
      return (
        <Link to="/affiliate/campaigns" onClick={onOpen} className={linkClass}>
          Go to campaigns {arrow}
        </Link>
      );
    case "wallet":
      return (
        <Link to="/affiliate/wallet" onClick={onOpen} className={linkClass}>
          Open wallet {arrow}
        </Link>
      );
    case "payouts":
      return (
        <Link to="/affiliate/payouts" onClick={onOpen} className={linkClass}>
          Go to payouts {arrow}
        </Link>
      );
    case "url":
      return (
        <Link to={target.url as "/affiliate/dashboard"} onClick={onOpen} className={linkClass}>
          {target.label} {arrow}
        </Link>
      );
  }
}

function IconAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground hover:text-foreground"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}

function NotificationItem({
  n,
  busy,
  onRead,
  onDelete,
}: {
  n: AffiliateNotification;
  busy: boolean;
  onRead: (read: boolean) => void;
  onDelete: () => void;
}) {
  const kind = NOTIFICATION_KIND[n.kind];
  return (
    <li
      className={cn(
        "group relative flex gap-3 px-4 py-4 transition-colors sm:gap-4 sm:px-5",
        n.read ? "hover:bg-surface/50" : "bg-primary-soft/25 hover:bg-primary-soft/40",
      )}
      aria-label={`${n.read ? "" : "Unread: "}${n.title}`}
    >
      {!n.read ? (
        <span className="absolute inset-y-0 left-0 w-0.5 bg-primary" aria-hidden="true" />
      ) : null}
      <span
        className={cn("grid size-10 shrink-0 place-items-center rounded-full", kind.tone)}
        aria-hidden="true"
      >
        <kind.icon className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className={cn("text-sm", n.read ? "font-medium" : "font-semibold")}>{n.title}</p>
          {n.important ? (
            <span className="rounded-full bg-destructive-soft px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-destructive">
              Important
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{n.description}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <time dateTime={n.at} title={new Date(n.at).toLocaleString("en-GB")}>
            {timeAgo(n.at)}
          </time>
          <span aria-hidden="true">·</span>
          <span>
            {kind.label} · {CATEGORY_LABEL[n.category]}
          </span>
          {n.target ? (
            <TargetLink target={n.target} onOpen={() => !n.read && onRead(true)} />
          ) : null}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-center gap-1 sm:flex-row sm:items-start">
        {n.read ? (
          <IconAction label="Mark as unread" onClick={() => onRead(false)} disabled={busy}>
            <Circle className="size-4" />
          </IconAction>
        ) : (
          <IconAction label="Mark as read" onClick={() => onRead(true)} disabled={busy}>
            <CircleCheck className="size-4" />
          </IconAction>
        )}
        <IconAction label="Delete notification" onClick={onDelete} disabled={busy}>
          <Trash2 className="size-4" />
        </IconAction>
      </div>
    </li>
  );
}

export function NotificationsPage({
  state,
  onChange,
}: {
  state: NotificationsQuery;
  onChange: (patch: Partial<NotificationsQuery>) => void;
}) {
  const q = useNotifications(state);
  const d = q.data;
  const m = useAffiliateMutations();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));
  const tabUnread = d?.unread[state.tab] ?? 0;
  const tabLabel = NOTIFICATION_TABS.find((t) => t.value === state.tab)!.label;

  async function setRead(n: AffiliateNotification, read: boolean) {
    setBusyId(n.id);
    try {
      await m.setNotificationRead(n.id, read);
    } catch {
      toast.error("Couldn't update the notification. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(n: AffiliateNotification) {
    setBusyId(n.id);
    try {
      await m.deleteNotification(n.id);
      toast.success("Notification deleted.", {
        description: n.title,
        action: {
          label: "Undo",
          onClick: () =>
            void m
              .restoreNotification(n.id)
              .then(() => toast.success("Notification restored."))
              .catch(() => toast.error("Couldn't restore the notification.")),
        },
      });
    } catch {
      toast.error("Couldn't delete the notification. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function markAll() {
    setMarkingAll(true);
    try {
      const changed = await m.markAllNotificationsRead(state.tab);
      toast.success(
        `${formatNumber(changed)} notification${changed === 1 ? "" : "s"} marked as read.`,
      );
    } catch {
      toast.error("Couldn't mark notifications as read. Try again.");
    } finally {
      setMarkingAll(false);
    }
  }

  // Group the page's notifications under Today / Yesterday / …
  const groups: { label: string; items: AffiliateNotification[] }[] = [];
  for (const n of d?.rows ?? []) {
    const label = dateGroup(n.at);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(n);
    else groups.push({ label, items: [n] });
  }

  return (
    <PageContainer>
      <PageHeader
        title="Notifications"
        description="Stay updated with your affiliate activity."
        actions={
          <Button
            variant="outline"
            className="h-9"
            disabled={!tabUnread || markingAll}
            onClick={() => void markAll()}
          >
            {markingAll ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CheckCheck className="size-4" />
            )}
            Mark All as Read
          </Button>
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your notifications"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <section
          aria-label="Notifications"
          aria-busy={q.fetching}
          className="rounded-xl border border-border bg-card shadow-card"
        >
          <div
            role="tablist"
            aria-label="Notification category"
            className="flex gap-1 overflow-x-auto border-b border-border px-3 scrollbar-slim"
          >
            {NOTIFICATION_TABS.map((t) => {
              const active = state.tab === t.value;
              const unread = d?.unread[t.value] ?? 0;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChange({ tab: t.value })}
                  className={cn(
                    "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  {unread ? (
                    <span
                      className="tabular rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground"
                      aria-label={`${unread} unread`}
                    >
                      {formatNumber(unread)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {d ? (
            <p className="border-b border-border px-5 py-2.5 text-xs text-muted-foreground">
              {formatNumber(d.total)} notification{d.total === 1 ? "" : "s"}
              {state.tab === "unread"
                ? ""
                : ` · ${tabUnread ? `${formatNumber(tabUnread)} unread` : "all read"}`}
            </p>
          ) : null}

          {q.loading ? (
            <div className="space-y-4 p-5" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex gap-4">
                  <Skeleton className="size-10 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-4 w-4/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : !d || d.rows.length === 0 ? (
            <div className="py-10">
              <EmptyState
                icon={
                  state.tab === "unread" ? (
                    <CheckCheck className="size-5 text-success" />
                  ) : (
                    <BellOff className="size-5 text-muted-foreground" />
                  )
                }
                title={
                  state.tab === "unread"
                    ? "You're all caught up"
                    : `No ${state.tab === "all" ? "" : `${tabLabel.toLowerCase()} `}notifications`
                }
                description={
                  state.tab === "unread"
                    ? "New activity on your referrals, commissions and payouts will show up here."
                    : "We'll let you know when something happens."
                }
                action={
                  state.tab === "all" ? undefined : (
                    <Button variant="outline" size="sm" onClick={() => onChange({ tab: "all" })}>
                      Show all notifications
                    </Button>
                  )
                }
              />
            </div>
          ) : (
            <>
              {groups.map((g) => (
                <div key={g.label}>
                  <h2 className="border-b border-border bg-surface/60 px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {g.label}
                  </h2>
                  <ul className="divide-y divide-border border-b border-border">
                    {g.items.map((n) => (
                      <NotificationItem
                        key={n.id}
                        n={n}
                        busy={busyId === n.id}
                        onRead={(read) => void setRead(n, read)}
                        onDelete={() => void remove(n)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
              <div className="px-5 py-3">
                <AdminPagination
                  label="Notifications pagination"
                  page={Math.min(state.page, pageCount)}
                  pageCount={pageCount}
                  pageSize={state.pageSize}
                  pageSizes={[20, 50]}
                  total={d.total}
                  onPageChange={(page) => onChange({ page })}
                  onPageSizeChange={(pageSize) => onChange({ pageSize, page: 1 })}
                />
              </div>
            </>
          )}
        </section>
      )}
    </PageContainer>
  );
}
