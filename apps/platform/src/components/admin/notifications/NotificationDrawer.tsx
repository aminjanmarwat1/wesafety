import { useEffect, useRef } from "react";
import { ArrowRight, BellOff, Clock, Mail, MailOpen, Trash2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { toast } from "sonner";
import { useNotification, useNotificationMutations } from "@/hooks/useAdminNotifications";
import type { AdminNotification } from "@/components/admin/notifications/notificationTypes";
import { CategoryBadge, NotificationIcon, NotificationTarget } from "./NotificationBits";
import { fullTime, relativeTime } from "./notificationMeta";

/** Opening a notification marks it as read. */
export function NotificationDrawer({
  id,
  onClose,
  onDelete,
}: {
  id: string | null;
  onClose: () => void;
  onDelete: (n: AdminNotification) => void;
}) {
  const q = useNotification(id);
  const { setRead } = useNotificationMutations();
  const n = q.data;
  const markedFor = useRef<string | null>(null);

  useEffect(() => {
    if (n && !n.read && markedFor.current !== n.id) {
      markedFor.current = n.id;
      void setRead([n.id], true).catch(() =>
        toast.error("Couldn't mark the notification as read. Try again."),
      );
    }
  }, [n, setRead]);

  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        <SheetDescription className="sr-only">Notification details</SheetDescription>
        {q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading notification</SheetTitle>
            <Skeleton className="size-12 rounded-xl" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Couldn't load the notification</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : !n ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
              <BellOff className="size-5" />
            </span>
            <SheetTitle className="text-base">Notification not found</SheetTitle>
            <p className="text-sm text-muted-foreground">It may have been deleted.</p>
          </div>
        ) : (
          <>
            <div className="border-b border-border bg-surface/60 p-6 pr-12">
              <div className="flex items-start gap-4">
                <NotificationIcon kind={n.kind} category={n.category} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CategoryBadge category={n.category} />
                    {n.priority === "high" ? (
                      <span className="rounded bg-destructive/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-destructive">
                        High priority
                      </span>
                    ) : null}
                  </div>
                  <SheetTitle className="mt-1.5 text-lg font-semibold leading-snug">
                    {n.title}
                  </SheetTitle>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <time dateTime={n.createdAt}>{fullTime(n.createdAt)}</time> ·{" "}
                    {relativeTime(n.createdAt)}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6 scrollbar-slim">
              <p className="text-[15px] font-medium leading-relaxed">{n.description}</p>
              <p className="text-sm leading-relaxed text-muted-foreground">{n.body}</p>
              {n.link ? (
                <Button asChild className="w-full sm:w-auto">
                  <NotificationTarget link={n.link} onClick={onClose}>
                    {n.link.label}
                    <ArrowRight className="size-4" />
                  </NotificationTarget>
                </Button>
              ) : null}
              {n.details.length ? (
                <>
                  <Separator />
                  <dl className="space-y-2.5 text-sm">
                    {n.details.map((d) => (
                      <div key={d.label} className="flex items-start justify-between gap-3">
                        <dt className="text-muted-foreground">{d.label}</dt>
                        <dd className="min-w-0 break-words text-right font-medium">{d.value}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              ) : null}
              <Separator />
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <User className="size-3.5" />
                    From
                  </dt>
                  <dd className="mt-0.5 font-medium">{n.actor}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="size-3.5" />
                    Reference
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs">{n.id}</dd>
                </div>
              </dl>
            </div>

            <div className="flex items-center gap-2 border-t border-border bg-surface/60 p-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  markedFor.current = n.id;
                  void setRead([n.id], !n.read);
                }}
              >
                {n.read ? <Mail className="size-4" /> : <MailOpen className="size-4" />}
                {n.read ? "Mark as unread" : "Mark as read"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => onDelete(n)}
              >
                <Trash2 className="size-4" />
                Delete
              </Button>
              <Button variant="outline" size="sm" className="ml-auto" onClick={onClose}>
                Close
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
