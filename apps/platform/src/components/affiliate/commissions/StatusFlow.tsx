import {
  ArrowDown,
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Hourglass,
  RotateCcw,
  Wallet,
} from "lucide-react";
import type { ApiCommission, CommissionStats } from "@/api/commissions";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { shortDate } from "./commissionMeta";

const steps = (days: number) =>
  [
    {
      key: "pending",
      label: "Pending",
      icon: Clock,
      text: "Earned when your referral's order is paid",
    },
    {
      key: "validation",
      label: "Validation",
      icon: Hourglass,
      text: `${days} days — a refund reduces or reverses the commission`,
    },
    {
      key: "available",
      label: "Available",
      icon: Wallet,
      text: "Validated and ready for a payout",
    },
    {
      key: "paid",
      label: "Paid",
      icon: CheckCircle2,
      text: "Marked paid by TST",
    },
  ] as const;

type StepKey = ReturnType<typeof steps>[number]["key"];

function Arrow() {
  return (
    <div className="flex items-center justify-center text-muted-foreground/60" aria-hidden="true">
      <ArrowDown className="size-4 lg:hidden" />
      <ArrowRight className="hidden size-4 lg:block" />
    </div>
  );
}

/** The whole-page explainer: each stage with how many commissions and how much sits there. */
export function StatusFlow({ stats, days }: { stats: CommissionStats; days: number }) {
  const amounts: Record<StepKey, { value: string; hint: string }> = {
    pending: {
      value: formatCurrency(stats.pending.amount),
      hint: `${formatNumber(stats.pending.count)} commissions`,
    },
    validation: { value: `${days} days`, hint: "Refund window per order" },
    available: {
      value: formatCurrency(stats.available.amount),
      hint: `${formatNumber(stats.available.count)} commissions`,
    },
    paid: {
      value: formatCurrency(stats.paid.amount),
      hint: `${formatNumber(stats.paid.count)} commissions`,
    },
  };
  return (
    <section
      aria-labelledby="flow-title"
      className="rounded-xl border border-border bg-card p-5 shadow-card"
    >
      <div>
        <h2 id="flow-title" className="text-sm font-semibold">
          How commissions move
        </h2>
        <p className="text-xs text-muted-foreground">
          Every commission follows the same path from sale to payout.
        </p>
      </div>
      <ol className="mt-4 grid grid-cols-1 gap-2 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] lg:items-stretch">
        {steps(days).map((s, i) => (
          <li key={s.key} className="contents">
            {i > 0 ? <Arrow /> : null}
            <div
              className={cn(
                "flex gap-3 rounded-lg border p-3",
                s.key === "validation"
                  ? "border-dashed border-border-strong bg-surface/50"
                  : "border-border bg-card",
              )}
            >
              <span
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-lg",
                  s.key === "pending" && "bg-warning-soft text-warning-foreground",
                  s.key === "validation" && "bg-muted text-muted-foreground",
                  s.key === "available" && "bg-info-soft text-info",
                  s.key === "paid" && "bg-success-soft text-success",
                )}
              >
                <s.icon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {i + 1}. {s.label}
                </p>
                <p className="tabular mt-0.5 text-base font-semibold">{amounts[s.key].value}</p>
                <p className="text-[11px] text-muted-foreground">{amounts[s.key].hint}</p>
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground/90">{s.text}</p>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Off the path:</span>
        <span className="inline-flex items-center gap-1.5">
          <RotateCcw className="size-3.5" />
          Reversed — refunded or taken back ({formatNumber(stats.reversed.count)} ·{" "}
          {formatCurrency(stats.reversed.amount)})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Ban className="size-3.5 text-destructive" />
          Cancelled — not eligible ({formatNumber(stats.cancelled.count)})
        </span>
      </div>
    </section>
  );
}

/** Compact vertical stepper for one commission, highlighting where it is now. */
export function CommissionStepper({ c }: { c: ApiCommission }) {
  const now = Date.now();
  const earned = new Date(c.earnedAt).getTime();
  const end = new Date(c.validationEndsAt).getTime();
  const progress = Math.min(1, Math.max(0, (now - earned) / Math.max(1, end - earned)));
  const stopped = c.status === "cancelled" || c.status === "reversed" ? c.status : null;
  const reached: Record<StepKey, boolean> = {
    pending: true,
    validation: c.status !== "cancelled",
    available:
      c.status === "available" ||
      c.status === "paid" ||
      (c.status === "reversed" && c.availableAt !== null),
    paid: c.status === "paid" || (c.status === "reversed" && c.paidAt !== null),
  };
  const current: StepKey =
    c.status === "paid" ? "paid" : c.status === "available" ? "available" : "validation";
  const detail: Record<StepKey, string> = {
    pending: shortDate(c.earnedAt),
    validation:
      c.status === "pending"
        ? `${Math.max(1, Math.ceil((end - now) / 86_400_000))} of ${c.validationDays} days left`
        : stopped && !c.availableAt
          ? `Stopped${c.reason ? ` — ${c.reason}` : ""}`
          : c.approvedAt
            ? "Approved early by TST"
            : `${c.validationDays} days · passed`,
    available: c.availableAt ? shortDate(c.availableAt) : "—",
    paid: c.paidAt ? shortDate(c.paidAt) : "—",
  };
  return (
    <ol aria-label="Commission status flow" className="space-y-0">
      {steps(c.validationDays).map((s, i, all) => {
        const isCurrent = !stopped && current === s.key;
        const failed =
          stopped !== null &&
          s.key === (c.availableAt ? (c.paidAt ? "paid" : "available") : "validation");
        return (
          <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">
            {i < all.length - 1 ? (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute left-[13px] top-7 h-[calc(100%-1.5rem)] w-px",
                  reached[all[i + 1]!.key] && !failed ? "bg-primary/50" : "bg-border",
                )}
              />
            ) : null}
            <span
              className={cn(
                "z-10 grid size-7 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
                failed
                  ? "border-destructive/40 bg-destructive-soft text-destructive"
                  : isCurrent
                    ? "border-primary bg-primary text-primary-foreground"
                    : reached[s.key]
                      ? "border-primary/40 bg-primary-soft text-primary"
                      : "border-border bg-card text-muted-foreground",
              )}
            >
              {failed ? (
                stopped === "cancelled" ? (
                  <Ban className="size-3.5" />
                ) : (
                  <RotateCcw className="size-3.5" />
                )
              ) : (
                i + 1
              )}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p
                className={cn(
                  "text-sm",
                  isCurrent || failed ? "font-semibold" : "font-medium",
                  !reached[s.key] && !failed && "text-muted-foreground",
                )}
              >
                {s.label}
                {isCurrent ? (
                  <span className="ml-2 text-[11px] font-medium text-primary">Current</span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">{detail[s.key]}</p>
              {s.key === "validation" && c.status === "pending" ? (
                <div
                  className="mt-1.5 h-1.5 rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Validation progress"
                  aria-valuenow={Math.round(progress * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-warning"
                    style={{ width: `${Math.max(4, progress * 100)}%` }}
                  />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
