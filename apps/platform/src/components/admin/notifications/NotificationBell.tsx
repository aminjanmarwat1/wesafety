import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { toast } from "sonner";
import { useNotificationMutations, useNotificationSummary } from "@/hooks/useAdminNotifications";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { cn } from "@/lib/utils";
import { NotificationIcon } from "./NotificationBits";
import { relativeTime } from "./notificationMeta";

/** Header bell: unread count and the latest notifications. */
export function NotificationBell() {
  const q = useNotificationSummary();
  const { markAllRead } = useNotificationMutations();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const unread = q.data?.unread ?? 0;
  const showBadge = useAdminSettings().data?.settings.notifications.showBadge ?? true;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            q.error
              ? "Notifications unavailable"
              : !q.loading && unread
                ? `Notifications, ${unread} unread`
                : "Notifications"
          }
        >
          <Bell className="size-[18px]" />
          {!q.loading && !q.error && unread && showBadge ? (
            <span className="tabular absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground ring-2 ring-background">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notifications</p>
            <p className="text-xs text-muted-foreground">
              {q.loading
                ? "Loading…"
                : q.error
                  ? "Unavailable"
                  : unread
                    ? `${unread} unread`
                    : "You're all caught up"}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            disabled={q.loading || q.error || !unread}
            onClick={() =>
              void markAllRead({ tab: "all", search: "", priority: "all", date: "all" }).catch(() =>
                toast.error("Couldn't mark notifications as read. Try again."),
              )
            }
          >
            <CheckCheck className="size-3.5" />
            Mark all as read
          </Button>
        </div>
        <ul className="max-h-[360px] divide-y divide-border overflow-y-auto scrollbar-slim">
          {q.error ? (
            <li className="px-4 py-4">
              <ErrorState title="We couldn't load notifications" onRetry={q.refetch} />
            </li>
          ) : q.loading ? (
            [0, 1, 2].map((k) => (
              <li key={k} className="flex gap-3 px-4 py-3">
                <Skeleton className="size-8 rounded-lg" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </li>
            ))
          ) : (
            (q.data?.latest ?? []).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void navigate({ to: "/admin/notifications", search: { n: n.id } });
                  }}
                  className={cn(
                    "flex w-full items-start gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-surface focus-visible:bg-surface",
                    !n.read && "bg-primary-soft/25",
                  )}
                >
                  <NotificationIcon kind={n.kind} category={n.category} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-sm",
                        n.read ? "font-medium" : "font-semibold",
                      )}
                    >
                      {n.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {n.description}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {relativeTime(n.createdAt)}
                    </span>
                  </span>
                  {!n.read ? (
                    <span
                      className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                      aria-label="Unread"
                    />
                  ) : null}
                </button>
              </li>
            ))
          )}
          {!q.loading && !q.error && q.data?.latest.length === 0 ? (
            <li className="px-4 py-8 text-center text-sm text-muted-foreground">
              No notifications yet.
            </li>
          ) : null}
        </ul>
        <div className="border-t border-border p-2">
          <Button asChild variant="ghost" size="sm" className="w-full">
            <Link to="/admin/notifications" onClick={() => setOpen(false)}>
              View all notifications
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
