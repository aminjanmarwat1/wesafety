import { useMemo } from "react";
import { BellOff, Check, CheckCheck, ChevronRight, Circle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesMutations, useSalesNotifications } from "@/hooks/useSalesAgentPortal";
import { cn } from "@/lib/utils";
import type { NotificationCategory, SalesNotification } from "./notificationMeta";
import {
  KIND,
  NOTIFICATION_TABS,
  dayGroup,
  fullTime,
  relativeTime,
  type NotificationTab,
} from "./notificationMeta";
import { useNotificationLink } from "./useNotificationLink";

function IconButton({
  label,
  onClick,
  children,
  className,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          onClick={onClick}
          className={cn("size-8 text-muted-foreground", className)}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Item({
  n,
  onOpen,
  onToggleRead,
  onDelete,
}: {
  n: SalesNotification;
  onOpen: () => void;
  onToggleRead: () => void;
  onDelete: () => void;
}) {
  const k = KIND[n.kind];
  const Icon = k.icon;
  return (
    <li
      className={cn(
        "group relative flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-surface",
        !n.read && "bg-primary-soft/25",
      )}
    >
      <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-full", k.tone)}>
        <Icon className="size-4" />
      </span>
      <button
        type="button"
        onClick={onOpen}
        disabled={!n.link && n.read}
        className="min-w-0 flex-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-default"
      >
        <span className="flex items-center gap-2">
          <span className={cn("truncate text-sm", n.read ? "font-medium" : "font-semibold")}>
            {n.title}
          </span>
          {!n.read ? (
            <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />
          ) : null}
        </span>
        <span className="mt-0.5 block text-[13px] text-muted-foreground">{n.description}</span>
        <time
          dateTime={n.at}
          title={fullTime(n.at)}
          className="mt-1 block text-[11px] text-subtle-foreground"
        >
          {relativeTime(n.at)}
          {n.link ? (
            <span className="ml-2 inline-flex items-center text-primary opacity-0 transition-opacity group-hover:opacity-100">
              Open <ChevronRight className="size-3" />
            </span>
          ) : null}
        </time>
      </button>
      <div className="flex shrink-0 items-center gap-0.5 sm:opacity-60 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        <IconButton label={n.read ? "Mark as unread" : "Mark as read"} onClick={onToggleRead}>
          {n.read ? <Circle className="size-4" /> : <Check className="size-4" />}
        </IconButton>
        <IconButton label="Delete" onClick={onDelete} className="hover:text-destructive">
          <Trash2 className="size-4" />
        </IconButton>
      </div>
    </li>
  );
}

export function NotificationsPage({
  tab,
  onTab,
}: {
  tab: NotificationTab;
  onTab: (tab: NotificationTab) => void;
}) {
  const q = useSalesNotifications(tab);
  const d = q.data;
  const m = useSalesMutations();
  const open = useNotificationLink();

  const items = useMemo(() => {
    if (!d) return [];
    if (tab === "all") return d.items;
    if (tab === "unread") return d.items.filter((n) => !n.read);
    return d.items.filter((n) => n.category === tab);
  }, [d, tab]);
  const groups = useMemo(() => {
    const map = new Map<string, SalesNotification[]>();
    for (const n of items) map.set(dayGroup(n.at), [...(map.get(dayGroup(n.at)) ?? []), n]);
    return [...map.entries()];
  }, [items]);

  const unreadHere = !d
    ? 0
    : tab === "all" || tab === "unread"
      ? d.unread.all
      : d.unread[tab as NotificationCategory];
  const tabLabel = NOTIFICATION_TABS.find((t) => t.value === tab)?.label ?? "";

  async function markAll() {
    const category = tab === "all" || tab === "unread" ? "all" : tab;
    const count = await m.markAllNotificationsRead(category);
    toast.success(
      count
        ? `Marked ${count} notification${count === 1 ? "" : "s"} as read.`
        : "Nothing unread here.",
    );
  }

  async function remove(n: SalesNotification) {
    await m.deleteNotifications([n.id]);
    toast.success("Notification deleted.", {
      description: n.title,
      action: {
        label: "Undo",
        onClick: () => void m.deleteNotifications([n.id], true),
      },
    });
  }

  return (
    <TooltipProvider delayDuration={300}>
      <PageContainer>
        <PageHeader
          title="Notifications"
          description="Updates on your leads, sales, commissions and payouts."
          actions={
            <Button
              variant="outline"
              className="h-9"
              onClick={() => void markAll()}
              disabled={!unreadHere}
            >
              <CheckCheck className="size-4" />
              Mark All as Read
            </Button>
          }
        />
        {q.error ? (
          <div className="rounded-xl border border-border bg-card py-10">
            <ErrorState
              title="We couldn't load your notifications"
              description="Check your connection and try again."
              onRetry={q.refetch}
            />
          </div>
        ) : (
          <div className="space-y-5">
            <Tabs value={tab} onValueChange={(v) => onTab(v as NotificationTab)}>
              <TabsList aria-label="Notification type">
                {NOTIFICATION_TABS.map((t) => {
                  const unread = !d
                    ? 0
                    : t.value === "all" || t.value === "unread"
                      ? d.unread.all
                      : d.unread[t.value];
                  return (
                    <TabsTrigger key={t.value} value={t.value} className="gap-1.5">
                      {t.label}
                      {unread && t.value !== "all" ? (
                        <span className="tabular rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">
                          {unread}
                          <span className="sr-only"> unread</span>
                        </span>
                      ) : null}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            </Tabs>

            <section
              aria-labelledby="notifications-title"
              className="rounded-xl border border-border bg-card"
            >
              <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                <h2 id="notifications-title" className="text-sm font-semibold">
                  {tabLabel}
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {d
                    ? `${items.length} notification${items.length === 1 ? "" : "s"} · ${unreadHere} unread`
                    : "Loading…"}
                </p>
              </div>
              {q.loading ? (
                <div className="space-y-3 p-5" aria-busy="true">
                  {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} className="h-14 w-full" />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="py-10">
                  <EmptyState
                    icon={<BellOff className="size-5 text-muted-foreground" />}
                    title={tab === "unread" ? "You're all caught up" : "No notifications here"}
                    description={
                      tab === "unread"
                        ? "New updates about your leads, sales and earnings will show up here."
                        : "When something happens in this area, you'll see it here."
                    }
                  />
                </div>
              ) : (
                <div>
                  {groups.map(([group, list]) => (
                    <section key={group} aria-label={group}>
                      <h3 className="border-b border-border/70 bg-surface/60 px-5 py-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                        {group}
                      </h3>
                      <ul className="divide-y divide-border/70">
                        {list.map((n) => (
                          <Item
                            key={n.id}
                            n={n}
                            onOpen={() => {
                              if (!n.read) void m.markNotifications([n.id]);
                              if (n.link) open(n.link);
                            }}
                            onToggleRead={() => void m.markNotifications([n.id], !n.read)}
                            onDelete={() => void remove(n)}
                          />
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </PageContainer>
    </TooltipProvider>
  );
}
