import { AlertTriangle, Check, Clock, Copy, Radio, User } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatCurrency } from "@/lib/format";
import type { AdminActivity } from "@/components/admin/activity/activityTypes";
import { ActivityIcon, ActivityTypeBadge, ImportantFlag } from "./ActivityBadges";
import { formatActivityTime, formatRelative } from "./activityMeta";

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </span>
      <div className="text-sm font-medium text-foreground">{children}</div>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </h3>
  );
}

/** `activity` stays set while closing so the content doesn't vanish mid-animation. */
export function ActivityDetailDrawer({
  activity,
  open,
  onOpenChange,
}: {
  activity: AdminActivity | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      toast.success(`${label} copied`);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error("Couldn't copy to the clipboard.");
    }
  }

  return (
    <Sheet open={open && activity !== null} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        {activity ? (
          <>
            <div className="border-b border-border bg-surface/60 p-6 pr-12">
              <div className="flex items-start gap-3">
                <ActivityIcon activity={activity} size="lg" />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => copy(activity.id, "Activity ID")}
                    className="inline-flex items-center gap-1.5 rounded-sm font-mono text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    aria-label={`Copy activity ID ${activity.id}`}
                  >
                    {activity.id}
                    {copied === activity.id ? (
                      <Check className="size-3 text-success" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                  </button>
                  <SheetTitle className="mt-0.5 text-base font-semibold text-foreground">
                    {activity.action}
                  </SheetTitle>
                  <SheetDescription className="sr-only">Details for this activity</SheetDescription>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <ActivityTypeBadge type={activity.type} />
                <StatusBadge status={activity.status} />
                {activity.important ? <ImportantFlag /> : null}
              </div>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-6 scrollbar-slim">
              <section>
                <SectionTitle>What happened</SectionTitle>
                <p className="rounded-lg border border-border/60 bg-surface/60 p-3 text-sm leading-relaxed text-foreground">
                  {activity.description}
                </p>
                {activity.failureReason ? (
                  <div
                    role="alert"
                    className="mt-3 flex gap-2 rounded-lg border border-destructive/20 bg-destructive-soft p-3 text-sm text-destructive"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>
                      <span className="font-semibold">Failure reason: </span>
                      {activity.failureReason}
                    </span>
                  </div>
                ) : null}
              </section>

              <Separator />

              <section>
                <SectionTitle>Who &amp; when</SectionTitle>
                <div className="grid grid-cols-2 gap-4">
                  <Field icon={<User className="size-3.5" />} label="Performed by">
                    {activity.actor.name}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {activity.actor.role}
                    </span>
                  </Field>
                  <Field icon={<Radio className="size-3.5" />} label="Source">
                    {activity.source}
                  </Field>
                  <Field icon={<Clock className="size-3.5" />} label="Timestamp">
                    {formatActivityTime(activity.occurredAt)}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {formatRelative(activity.occurredAt)}
                    </span>
                  </Field>
                </div>
              </section>

              <Separator />

              <section>
                <SectionTitle>Related record</SectionTitle>
                <dl className="space-y-3 rounded-lg border border-border p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Record type</dt>
                    <dd className="font-medium text-foreground">{activity.record.kind}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Reference</dt>
                    <dd className="font-mono font-semibold text-foreground">
                      {activity.record.id}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Name</dt>
                    <dd className="truncate text-right font-medium text-foreground">
                      {activity.record.label}
                    </dd>
                  </div>
                  {activity.amount !== undefined ? (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Amount</dt>
                      <dd className="font-semibold text-foreground">
                        {formatCurrency(activity.amount)}
                      </dd>
                    </div>
                  ) : null}
                  {activity.details.map((detail) => (
                    <div key={detail.label} className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">{detail.label}</dt>
                      <dd className="truncate text-right font-medium text-foreground">
                        {detail.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>

            <div className="flex items-center gap-3 border-t border-border bg-surface/60 p-4">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
              <Button
                size="sm"
                className="flex-1"
                onClick={() => copy(activity.record.id, "Record reference")}
              >
                {copied === activity.record.id ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                Copy record reference
              </Button>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
