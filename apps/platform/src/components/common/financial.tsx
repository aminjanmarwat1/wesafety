import type { ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/format";
import { StatusBadge } from "./StatusBadge";

export function CurrencyDisplay({
  amount,
  decimals = false,
  compact = false,
  tone = "default",
  className,
}: {
  amount: number;
  decimals?: boolean | undefined;
  compact?: boolean | undefined;
  tone?: "default" | "positive" | "negative" | "muted" | undefined;
  className?: string | undefined;
}) {
  const toneClass = {
    default: "text-foreground",
    positive: "text-success",
    negative: "text-destructive",
    muted: "text-muted-foreground",
  }[tone];

  return (
    <span className={cn("tabular font-medium", toneClass, className)}>
      {formatCurrency(amount, { decimals, compact })}
    </span>
  );
}

export function AmountCard({
  label,
  amount,
  hint,
  tone = "default",
}: {
  label: string;
  amount: number;
  hint?: string | undefined;
  tone?: "default" | "positive" | "negative" | "muted" | undefined;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <CurrencyDisplay
        amount={amount}
        decimals
        tone={tone}
        className="mt-1.5 block text-xl font-semibold"
      />
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function WalletBalance({
  owner,
  available,
  pending,
  lifetime,
  action,
}: {
  owner: string;
  available: number;
  pending: number;
  lifetime: number;
  action?: ReactNode | undefined;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-card">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{owner}</p>
          <p className="text-xs text-muted-foreground">Wallet balance</p>
        </div>
        {action}
      </div>
      <CurrencyDisplay amount={available} decimals className="mt-4 block text-2xl font-semibold" />
      <p className="text-xs text-muted-foreground">Available balance</p>
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs">
        <div>
          <p className="text-muted-foreground">Pending</p>
          <CurrencyDisplay amount={pending} tone="muted" />
        </div>
        <div>
          <p className="text-muted-foreground">Lifetime earned</p>
          <CurrencyDisplay amount={lifetime} />
        </div>
      </div>
    </div>
  );
}

export function TransactionRow({
  description,
  reference,
  direction,
  amount,
  status,
  date,
}: {
  description: string;
  reference: string;
  direction: "credit" | "debit";
  amount: number;
  status: string;
  date: string;
}) {
  const isCredit = direction === "credit";
  return (
    <div className="flex items-center gap-4 py-3">
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-full",
          isCredit ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive",
        )}
      >
        {isCredit ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{description}</p>
        <p className="truncate text-xs text-muted-foreground">
          {reference} · {date}
        </p>
      </div>
      <div className="hidden sm:block">
        <StatusBadge status={status} />
      </div>
      <CurrencyDisplay
        amount={isCredit ? amount : -amount}
        decimals
        tone={isCredit ? "positive" : "negative"}
        className="shrink-0 text-sm"
      />
    </div>
  );
}

export function CommissionBadge({ rate, amount }: { rate: number; amount: number }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-md border border-primary/15 bg-primary-soft px-2 py-1 text-xs font-medium text-primary">
      {rate}%<span className="tabular">{formatCurrency(amount)}</span>
    </span>
  );
}
