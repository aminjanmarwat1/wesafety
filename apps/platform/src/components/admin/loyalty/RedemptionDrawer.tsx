import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, Check, Copy, PackageCheck, SearchX, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useRedemption } from "@/hooks/useLoyalty";
import { cn } from "@/lib/utils";
import { MemberLink, RedemptionStatusBadge, RewardIcon, TierBadge } from "./LoyaltyBits";
import { CATEGORY_LABEL, dateTime, pts } from "./loyaltyMeta";
import type { RedemptionAction } from "./useRedemptionActions";

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </h3>
  );
}

const STEP_LABEL = {
  requested: "Requested",
  auto_approved: "Approved automatically",
  approved: "Approved",
  completed: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled",
} as const;

export function RedemptionDrawer({
  id,
  onClose,
  onAction,
}: {
  id: string | null;
  onClose: () => void;
  onAction: (
    action: RedemptionAction,
    target: {
      id: string;
      points: number;
      user: { name: string };
      reward: { name: string; fulfilment: "digital" | "physical" };
    },
  ) => void;
}) {
  const q = useRedemption(id);
  const r = q.data;
  const [copied, setCopied] = useState(false);

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Code copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy to the clipboard.");
    }
  }

  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        <SheetDescription className="sr-only">Redemption details</SheetDescription>
        {q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading redemption</SheetTitle>
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Couldn't load the redemption</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : !r ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <SearchX className="size-6 text-muted-foreground" />
            <SheetTitle className="text-base">Redemption not found</SheetTitle>
            <p className="text-sm text-muted-foreground">There's no redemption with ID {id}.</p>
          </div>
        ) : (
          <>
            <div className="border-b border-border bg-surface/60 p-6 pr-12">
              <div className="flex items-start gap-3">
                <RewardIcon category={r.reward.category} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs font-semibold text-muted-foreground">{r.id}</p>
                  <SheetTitle className="mt-0.5 text-base font-semibold">
                    {r.reward.name}
                  </SheetTitle>
                  <p className="text-xs text-muted-foreground">
                    {r.reward.category ? CATEGORY_LABEL[r.reward.category] : "Reward"} ·{" "}
                    {r.reward.fulfilment === "physical" ? "Delivered" : "Digital"}
                  </p>
                </div>
              </div>
              <p className="tabular mt-4 text-3xl font-semibold tracking-tight">−{pts(r.points)}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <RedemptionStatusBadge status={r.status} />
                <span className="text-xs text-muted-foreground">
                  Requested {dateTime(r.requestedAt)} · {r.channel}
                </span>
              </div>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-6 scrollbar-slim">
              {r.status === "rejected" && r.rejectionReason ? (
                <p
                  role="note"
                  className="flex gap-2 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm"
                >
                  <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                  {r.rejectionReason} The points went back to the member.
                </p>
              ) : null}
              {r.code ? (
                <section>
                  <SectionTitle>Voucher code</SectionTitle>
                  <button
                    type="button"
                    onClick={() => void copyCode(r.code!)}
                    className="flex w-full items-center justify-between rounded-lg border border-dashed border-primary/40 bg-primary-soft/40 px-4 py-3 font-mono text-lg font-semibold tracking-wider outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Copy code ${r.code}`}
                  >
                    {r.code}
                    {copied ? (
                      <Check className="size-4 text-success" />
                    ) : (
                      <Copy className="size-4 text-muted-foreground" />
                    )}
                  </button>
                </section>
              ) : null}

              <section>
                <SectionTitle>Member</SectionTitle>
                <div className="rounded-lg border border-border p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <MemberLink id={r.user.id} name={r.user.name} className="font-medium" />
                    <TierBadge tier={r.member.tier} />
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {r.user.id} · {r.user.email}
                  </p>
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-md bg-surface px-2 py-1.5">
                      <dt className="text-[11px] text-muted-foreground">Balance</dt>
                      <dd className="tabular text-sm font-semibold">
                        {r.member.balance.toLocaleString("en-US")}
                      </dd>
                    </div>
                    <div className="rounded-md bg-surface px-2 py-1.5">
                      <dt className="text-[11px] text-muted-foreground">On hold</dt>
                      <dd className="tabular text-sm font-semibold">
                        {r.member.reserved.toLocaleString("en-US")}
                      </dd>
                    </div>
                    <div className="rounded-md bg-surface px-2 py-1.5">
                      <dt className="text-[11px] text-muted-foreground">Lifetime</dt>
                      <dd className="tabular text-sm font-semibold">
                        {r.member.lifetime.toLocaleString("en-US")}
                      </dd>
                    </div>
                  </dl>
                </div>
              </section>

              {r.rewardInfo ? (
                <>
                  <Separator />
                  <section>
                    <SectionTitle>Reward</SectionTitle>
                    <p className="text-sm text-muted-foreground">{r.rewardInfo.description}</p>
                    <Link
                      to="/admin/loyalty/rewards/$id"
                      params={{ id: r.rewardInfo.id }}
                      className="mt-2 inline-block text-sm font-medium text-primary outline-none hover:underline focus-visible:underline"
                    >
                      Open reward
                    </Link>
                  </section>
                </>
              ) : null}

              <Separator />
              <section>
                <SectionTitle>Timeline</SectionTitle>
                <ol className="space-y-3">
                  {r.history.map((h, i) => (
                    <li key={`${h.at}-${i}`} className="relative flex gap-3">
                      {i < r.history.length - 1 ? (
                        <span
                          aria-hidden="true"
                          className="absolute left-[5px] top-4 h-full w-px bg-border"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 bg-card",
                          h.action === "rejected" || h.action === "cancelled"
                            ? "border-destructive"
                            : "border-primary",
                        )}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{STEP_LABEL[h.action]}</p>
                        <p className="text-xs text-muted-foreground">
                          {h.actor} · {dateTime(h.at)}
                        </p>
                        {h.note ? <p className="text-sm text-foreground/80">{h.note}</p> : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface/60 p-4">
              {r.actions.approve ? (
                <Button size="sm" onClick={() => onAction("approve", r)}>
                  <BadgeCheck className="size-4" />
                  {r.reward.fulfilment === "physical" ? "Approve" : "Approve & issue"}
                </Button>
              ) : null}
              {r.actions.complete ? (
                <Button size="sm" onClick={() => onAction("complete", r)}>
                  <PackageCheck className="size-4" />
                  Mark delivered
                </Button>
              ) : null}
              {r.actions.reject ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={() => onAction("reject", r)}
                >
                  <XCircle className="size-4" />
                  Reject
                </Button>
              ) : null}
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
