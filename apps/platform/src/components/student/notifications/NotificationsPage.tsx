import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  Award,
  BadgeCheck,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Gift,
  GraduationCap,
  Megaphone,
  PlayCircle,
  RotateCcw,
  Trash2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useNotificationActions, useStudentNotifications } from "@/hooks/useStudentPortal";
import { cn } from "@/lib/utils";
import type { NotificationKind, NotificationLink, StudentNotification } from "./notificationMeta";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { ago, dateTime } from "../studentMeta";
import { NOTIFICATION_TABS, type NotificationTab } from "./notificationMeta";

const KIND: Record<NotificationKind, { icon: typeof Bell; tone: string }> = {
  enrolled: { icon: GraduationCap, tone: "bg-primary-soft text-primary" },
  new_lesson: { icon: PlayCircle, tone: "bg-primary-soft text-primary" },
  assessment: { icon: ClipboardCheck, tone: "bg-primary-soft text-primary" },
  reminder: { icon: Clock, tone: "bg-primary-soft text-primary" },
  course_completed: { icon: CheckCircle2, tone: "bg-success-soft text-success" },
  certificate: { icon: Award, tone: "bg-success-soft text-success" },
  certificate_verified: { icon: BadgeCheck, tone: "bg-success-soft text-success" },
  payment_received: { icon: CreditCard, tone: "bg-success-soft text-success" },
  payment_pending: { icon: Clock, tone: "bg-warning-soft text-warning-foreground" },
  payment_failed: { icon: AlertCircle, tone: "bg-destructive-soft text-destructive" },
  refund: { icon: RotateCcw, tone: "bg-muted text-muted-foreground" },
  referral: { icon: UserPlus, tone: "bg-primary-soft text-primary" },
  reward: { icon: Gift, tone: "bg-warning-soft text-warning-foreground" },
  announcement: { icon: Megaphone, tone: "bg-muted text-muted-foreground" },
};

const TAB_LABEL: Record<NotificationTab, string> = {
  all: "All",
  unread: "Unread",
  course: "Courses",
  order: "Orders",
  certificate: "Certificates",
  reward: "Rewards",
};

function inTab(n: StudentNotification, tab: NotificationTab) {
  return tab === "all" ? true : tab === "unread" ? !n.read : n.category === tab;
}

/** Today / Yesterday / This week / Earlier. */
function group(iso: string) {
  const day = new Date(iso).setHours(0, 0, 0, 0);
  const today = new Date().setHours(0, 0, 0, 0);
  const days = Math.round((today - day) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "This week" : "Earlier";
}

function useOpenLink() {
  const navigate = useNavigate();
  return (link: NotificationLink) => {
    switch (link.to) {
      case "/student/courses/$courseId":
        return navigate({ to: link.to, params: { courseId: link.courseId } });
      case "/student/certificates":
        return navigate({ to: link.to, search: { certificate: link.certificate } });
      case "/student/orders":
        return navigate({ to: link.to, search: { order: link.order } });
      case "/student/payments":
        return navigate({ to: link.to, search: { payment: link.payment } });
      default:
        return navigate({ to: link.to });
    }
  };
}

function NotificationRow({
  n,
  onOpen,
  onRead,
  onDelete,
}: {
  n: StudentNotification;
  onOpen: () => void;
  onRead: () => void;
  onDelete: () => void;
}) {
  const k = KIND[n.kind];
  const body = (
    <>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", k.tone)}>
        <k.icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={cn("text-sm", n.read ? "font-medium" : "font-semibold")}>{n.title}</span>
          {!n.read ? (
            <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />
          ) : null}
        </span>
        <span className="mt-0.5 block text-sm leading-relaxed text-muted-foreground">
          {n.description}
        </span>
        <span className="mt-1 block text-[11px] text-subtle-foreground" title={dateTime(n.at)}>
          {ago(n.at)}
        </span>
      </span>
    </>
  );
  return (
    <li
      className={cn(
        "group relative flex items-start gap-2 px-3 py-3 transition-colors sm:px-5",
        !n.read && "bg-primary-soft/30",
      )}
    >
      {n.link ? (
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-start gap-3.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-start gap-3.5">{body}</div>
      )}
      <div className="flex shrink-0 items-center gap-0.5 sm:opacity-60 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
        {!n.read ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={onRead}
            aria-label={`Mark "${n.title}" as read`}
            title="Mark read"
          >
            <Check className="size-4" />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon"
          className="size-8 hover:text-destructive"
          onClick={onDelete}
          aria-label={`Delete "${n.title}"`}
          title="Delete"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </li>
  );
}

export function NotificationsPage({
  tab,
  onTab,
}: {
  tab: NotificationTab;
  onTab: (t: NotificationTab) => void;
}) {
  const q = useStudentNotifications(tab);
  const { markRead, remove, restore } = useNotificationActions();
  const open = useOpenLink();
  const all = q.data ?? [];
  const unread = q.unreadCount;
  const rows = all.filter((n) => inTab(n, tab));

  const groups: { label: string; items: StudentNotification[] }[] = [];
  for (const n of rows) {
    const label = group(n.at);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(n);
    else groups.push({ label, items: [n] });
  }

  function onDelete(n: StudentNotification) {
    remove.mutate(n.id, {
      onSuccess: () =>
        toast("Notification deleted", {
          description: n.title,
          action: { label: "Undo", onClick: () => restore.mutate(n.id) },
        }),
    });
  }

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        title="Notifications"
        description="Updates about your courses, orders, certificates and rewards."
        actions={
          <Button
            variant="outline"
            disabled={!unread || markRead.isPending}
            onClick={() =>
              markRead.mutate("all", {
                onSuccess: (count) =>
                  toast.success("All caught up", {
                    description: `${count} notification${count === 1 ? "" : "s"} marked as read.`,
                  }),
              })
            }
          >
            <CheckCheck className="size-4" />
            Mark All Read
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
        <div className="space-y-4">
          <PageViewTabs
            label="Notification filter"
            value={tab}
            onChange={onTab}
            className="max-w-full overflow-x-auto scrollbar-slim"
            tabs={NOTIFICATION_TABS.map((t) => ({
              value: t,
              label: TAB_LABEL[t],
              count: q.counts ? (t === "unread" ? unread : (q.counts[t]?.total ?? 0)) : undefined,
            }))}
          />

          <section
            aria-label={`${TAB_LABEL[tab]} notifications`}
            className="overflow-hidden rounded-xl border border-border bg-card"
          >
            {q.loading ? (
              <div className="space-y-4 p-5" aria-busy="true">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="flex gap-3.5">
                    <Skeleton className="size-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-48" />
                      <Skeleton className="h-4 w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="py-10">
                <EmptyState
                  icon={
                    tab === "unread" ? (
                      <CheckCheck className="size-5" />
                    ) : (
                      <BellOff className="size-5" />
                    )
                  }
                  title={tab === "unread" ? "You're all caught up" : "No notifications"}
                  description={
                    tab === "unread"
                      ? "New updates will appear here."
                      : `You don't have any ${tab === "all" ? "" : `${TAB_LABEL[tab].toLowerCase()} `}notifications right now.`
                  }
                />
              </div>
            ) : (
              groups.map((g) => (
                <div key={g.label} className="border-b border-border last:border-b-0">
                  <h2 className="bg-surface/60 px-5 py-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                    {g.label}
                  </h2>
                  <ul className="divide-y divide-border/60">
                    {g.items.map((n) => (
                      <NotificationRow
                        key={n.id}
                        n={n}
                        onOpen={() => {
                          if (!n.read) markRead.mutate([n.id]);
                          if (n.link) void open(n.link);
                        }}
                        onRead={() =>
                          markRead.mutate([n.id], {
                            onSuccess: () => toast.success("Marked as read"),
                          })
                        }
                        onDelete={() => onDelete(n)}
                      />
                    ))}
                  </ul>
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </PageContainer>
  );
}
