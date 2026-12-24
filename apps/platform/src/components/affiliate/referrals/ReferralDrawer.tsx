import { Link } from "@tanstack/react-router";
import { AlertCircle, Ban, CircleCheck, Clock, Info, MousePointerClick, RotateCcw, ShoppingCart, UserPlus } from "lucide-react";
import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { ReferralDetail } from "@/api/referrals";
import { useReferralDetail } from "@/hooks/useAffiliates";
import { formatCurrency, initials } from "@/lib/format";
import { REFERRAL_STAGE, visitorLabel } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";

const dateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";

const EVENT_STYLE: Record<ReferralDetail["timeline"][number]["kind"], { icon: typeof Info; dot: string }> = {
  click: { icon: MousePointerClick, dot: "bg-info-soft text-info" },
  signup: { icon: UserPlus, dot: "bg-info-soft text-info" },
  order: { icon: ShoppingCart, dot: "bg-muted text-muted-foreground" },
  payment: { icon: CircleCheck, dot: "bg-success-soft text-success" },
  cancel: { icon: Ban, dot: "bg-muted text-muted-foreground" },
  refund: { icon: RotateCcw, dot: "bg-warning-soft text-warning-foreground" },
  admin: { icon: AlertCircle, dot: "bg-destructive-soft text-destructive" },
  expiry: { icon: Clock, dot: "bg-muted text-muted-foreground" },
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

function Body({ d }: { d: ReferralDetail }) {
  const r = d.referral;
  const s = REFERRAL_STAGE[r.status];
  const name = r.customer?.name ?? visitorLabel;
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
            {r.customer ? initials(name) : "?"}
          </span>
          <div className="min-w-0">
            <SheetTitle className="truncate">{name}</SheetTitle>
            <SheetDescription className="font-mono text-xs">{r.id}</SheetDescription>
          </div>
          <div className="ml-auto">
            <ToneBadge tone={s.tone} label={s.label} />
          </div>
        </div>
        <p
          className={cn(
            "mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-xs",
            r.status === "rejected" ? "bg-destructive-soft text-destructive" : "bg-surface text-muted-foreground",
          )}
        >
          <Info className="mt-px size-3.5 shrink-0" />
          {r.reason ?? s.description}
        </p>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <section aria-labelledby="ref-details-title">
          <h3 id="ref-details-title" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Referral
          </h3>
          <dl className="mt-1 divide-y divide-border">
            <Row label="Referral ID">
              <span className="font-mono">{r.id}</span>
            </Row>
            <Row label="Learner">{name}</Row>
            <Row label="Referral link">
              {r.link ? (
                <>
                  <Link
                    to="/affiliate/referral-links"
                    search={{ link: r.link.code }}
                    className="rounded-sm text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {r.link.name}
                  </Link>
                  <span className="block font-mono text-[11px] font-normal text-muted-foreground">{r.link.code}</span>
                </>
              ) : (
                r.sourceLabel
              )}
            </Row>
            <Row label="How">{r.sourceLabel}</Row>
            <Row label="First click">{dateTime(d.attribution.firstClickAt ?? r.clickedAt)}</Row>
            <Row label="Sign-up date">{dateTime(r.registeredAt)}</Row>
            <Row label="Conversion date">{dateTime(r.convertedAt)}</Row>
            {r.status === "clicked" || r.status === "registered" ? <Row label="Counts until">{dateTime(r.expiresAt)}</Row> : null}
          </dl>
        </section>

        <section aria-labelledby="ref-order-title" className="rounded-xl border border-border bg-surface/40 px-4">
          <h3 id="ref-order-title" className="pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Orders &amp; commission
          </h3>
          <dl className="divide-y divide-border">
            {d.orders.length === 0 ? (
              <Row label="Order">No order yet</Row>
            ) : (
              d.orders.map((o) => (
                <Row key={o.id} label={o.courseTitle ?? "Order"}>
                  <span className="font-mono">{o.id}</span>
                  <span className={cn("block text-[11px] font-normal", o.countsAsConversion ? "text-success" : "text-muted-foreground")}>
                    {o.countsAsConversion ? `Paid · ${formatCurrency(o.netPaid)}` : o.status === "pending" ? "Awaiting payment" : `${o.status} — doesn't count`}
                  </span>
                </Row>
              ))
            )}
            <Row label="Revenue">{r.revenue ? formatCurrency(r.revenue) : "—"}</Row>
            <Row label="Commission">{r.commission ? formatCurrency(r.commission) : <span className="text-muted-foreground">None yet</span>}</Row>
          </dl>
        </section>

        <section aria-labelledby="ref-timeline-title">
          <h3 id="ref-timeline-title" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Timeline
          </h3>
          <ol className="relative mt-3 space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-border">
            {d.timeline.map((e, i) => {
              const st = EVENT_STYLE[e.kind];
              return (
                <li key={i} className="relative flex gap-3">
                  <span className={cn("z-10 grid size-7 shrink-0 place-items-center rounded-full ring-4 ring-background", st.dot)}>
                    <st.icon className="size-3.5" />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-sm font-medium">{e.text}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{dateTime(e.at)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mt-4 text-[11px] text-muted-foreground">
            Attribution: {d.attribution.model.toLowerCase()} within {d.attribution.windowDays} days.
          </p>
        </section>
      </div>
    </>
  );
}

export function ReferralDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useReferralDetail(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        {q.notFound ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Referral not found</SheetTitle>
            <EmptyState title="Referral not found" description="Check the referral ID and try again." />
          </div>
        ) : q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Referral</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading || !q.data ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading referral</SheetTitle>
            <div className="flex items-center gap-3">
              <Skeleton className="size-11 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
            <Skeleton className="h-56" />
            <Skeleton className="h-32" />
          </div>
        ) : (
          <Body d={q.data} />
        )}
      </SheetContent>
    </Sheet>
  );
}
