import { ChevronDown, ChevronRight } from "lucide-react";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CommissionsResult } from "@/api/sales";
import { longDate } from "../customers/customerMeta";

/** Which slice of the table a flow step shows. */
export type FlowStep =
  "sale" | "refund_window" | "validation" | "available" | "paid" | "rejected" | "reversed";

function Arrow() {
  return (
    <span className="grid place-items-center text-subtle-foreground" aria-hidden="true">
      <ChevronDown className="size-4 lg:hidden" />
      <ChevronRight className="hidden size-4 lg:block" />
    </span>
  );
}

/** Sale → Pending → Validation → Available → Paid, with what's in each step right now. */
export function CommissionFlow({
  flow,
  walletBalance,
  active,
  onStep,
}: {
  flow: CommissionsResult["flow"];
  walletBalance: number;
  active: FlowStep | null;
  onStep: (step: FlowStep) => void;
}) {
  const steps: { key: FlowStep; label: string; value: string; note: string; count: number }[] = [
    {
      key: "sale",
      label: "Sale",
      value: formatCurrency(flow.sales.amount),
      note: `${formatNumber(flow.sales.count)} orders recorded`,
      count: flow.sales.count,
    },
    {
      key: "refund_window",
      label: "Pending",
      value: formatCurrency(flow.refundWindow.amount),
      note: `${flow.refundWindow.count} in the 5-day refund window`,
      count: flow.refundWindow.count,
    },
    {
      key: "validation",
      label: "Validation",
      value: formatCurrency(flow.validation.amount),
      note: `${flow.validation.count} being checked (2 days)`,
      count: flow.validation.count,
    },
    {
      key: "available",
      label: "Available",
      value: formatCurrency(flow.available.amount),
      note: walletBalance
        ? `In your wallet · balance ${formatCurrency(walletBalance)}`
        : `${flow.available.count} ready for payout`,
      count: flow.available.count,
    },
    {
      key: "paid",
      label: "Paid",
      value: formatCurrency(flow.paid.amount),
      note: `${formatNumber(flow.paid.count)} commissions paid`,
      count: flow.paid.count,
    },
  ];
  return (
    <section aria-labelledby="flow-title" className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="flow-title" className="text-sm font-semibold">
            Commission Flow
          </h2>
          <p className="text-xs text-muted-foreground">
            Every sale earns 10%. Click a step to see those commissions below.
          </p>
        </div>
      </div>
      <ol className="grid grid-cols-1 items-stretch gap-1 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr_auto_1fr]">
        {steps.map((s, i) => (
          <li key={s.key} className="contents">
            {i > 0 ? <Arrow /> : null}
            <button
              type="button"
              aria-pressed={active === s.key}
              onClick={() => onStep(s.key)}
              className={cn(
                "flex min-w-0 flex-col rounded-lg border px-3.5 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
                active === s.key
                  ? "border-primary/40 bg-primary-soft/60"
                  : "border-border/80 hover:bg-surface",
              )}
            >
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold",
                    s.key === "paid"
                      ? "bg-success text-white"
                      : s.key === "available"
                        ? "bg-primary text-primary-foreground"
                        : "bg-primary-soft text-primary",
                  )}
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
                <span className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  {s.label}
                </span>
              </span>
              <span className="tabular mt-2 truncate text-base font-semibold">{s.value}</span>
              <span className="mt-0.5 text-[11px] text-muted-foreground">{s.note}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>Didn't make it:</span>
        {(
          [
            { key: "rejected", label: "Rejected", v: flow.rejected, hint: "failed validation" },
            { key: "reversed", label: "Reversed", v: flow.reversed, hint: "order refunded" },
          ] as const
        ).map((x) => (
          <button
            key={x.key}
            type="button"
            aria-pressed={active === x.key}
            onClick={() => onStep(x.key)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
              active === x.key
                ? "border-destructive/40 bg-destructive/5 text-destructive"
                : "border-border hover:bg-surface",
            )}
          >
            {x.label} · {x.v.count} · {formatCurrency(x.v.amount)}
            <span className="sr-only"> ({x.hint})</span>
          </button>
        ))}
      </div>
    </section>
  );
}
